# $Lazi PFP Generator

Community PFP generator: users type a customization, the backend edits the
original Lazi artwork with Gemini (Nano Banana 2) using it as a style reference,
so every output stays the same crayon lizard.

## Setup (5 min)

1. Get a Vercel AI Gateway key (vercel.com dashboard → AI Gateway → API Keys) —
   every account gets $5 of free credits refreshing every 30 days, and the
   gateway serves the same Nano Banana 2 model. Put it in `.env` as
   `AI_GATEWAY_API_KEY`. (Alternative: a direct Google key as `GEMINI_API_KEY`,
   but Google's free tier no longer covers image models — needs billing.)
2. Drop the ORIGINAL Lazi artwork in this folder as `lazi.png`
   (the money-counting pool one — highest resolution you have, square).
   Optional: `public/favicon.png` and `public/lazi-og.png` (1200x630) for link previews.
3. ```
   cp .env.example .env   # paste your key
   npm install
   npm start              # runs on :3400
   ```

## Deploy on your Hetzner box (Caddy)

```
your-lazi-domain.xyz {     # whatever domain you point at the box
    reverse_proxy localhost:3400
}
```

Run it with pm2 (or systemd) like your other bots:
```
pm2 start server.js --name lazi-pfp
pm2 save
```

## Cost protection

- `PER_IP_DAILY` — generations per visitor per day (default 3)
- `GLOBAL_DAILY` — absolute daily cap across everyone (default 300 ≈ $13.50
  worst case on paid tier, $0 while you're within the free tier)
- Counters are in-memory and reset daily; restarting the server resets them too.
- Check usage: `GET /api/health`

## Tuning the style

The locked prompt lives in `BASE_PROMPT` in server.js. If outputs drift from
the original style, tighten the wording there — the reference image does most
of the work though.
