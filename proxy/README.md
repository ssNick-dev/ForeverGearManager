# WIM model proxy

A small Cloudflare Worker that gives the WIM site its **3D model** screen.
GitHub Pages only serves static files, and browsers stop it from reading
Wowhead's model files or calling Blizzard's API directly, so this Worker sits in between:

| Route | What it does |
| --- | --- |
| `/modelviewer/...` | Passes Wowhead's model files (wow.zamimg.com) through, with CORS, cached for a week |
| `/env` | Checks which Wowhead model folder exists for Forever (`forever`, `classicplus`, `classic`) |
| `/items?ids=1,2` | Reads each item's display ID from Wowhead's Forever database (`wowhead.com/forever/item=ID&xml`) |
| `/character/<region>/<realm>/<name>` | Reads race, gender, face/hair/skin and shown gear (transmog included) from Blizzard's profile API, namespace `profile-forever-<region>` |

It only answers the sites listed in `ALLOWED_ORIGINS` in `wrangler.toml`, so other sites can't use it.
The free Cloudflare plan (100,000 requests a day) is far more than this needs.

## Set it up (about 10 minutes)

1. **Blizzard API key.** Sign in at <https://develop.battle.net/access/clients>, choose *Create client*,
   give it any name and fill in the rest of the form (no redirect URL or website is needed for this
   use). Copy the **Client ID** and **Client Secret**.
2. **Cloudflare account.** Make a free account at <https://dash.cloudflare.com/sign-up>.
3. **Deploy.** With Node.js installed, in this `proxy` folder run:
   ```
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put BLIZZARD_CLIENT_ID
   npx wrangler secret put BLIZZARD_CLIENT_SECRET
   ```
   `deploy` prints the Worker address, such as `https://wim-model-proxy.<you>.workers.dev`.
4. **Point the site at it.** Either paste that address on the site's *3D model* screen (saved in
   that browser only), or, so every visitor gets it, add it under the GitHub repository's
   *Settings > Secrets and variables > Actions > Variables* as `MODEL_PROXY_URL` and rerun the deploy.

## Check it works

Open these in a browser (replace the address):

- `https://wim-model-proxy.<you>.workers.dev/env` should list at least one folder.
- `.../items?ids=19019` should return a `displayId`.
- `.../character/us/<realm>/<name>?debug=1` should return the character's look, with Blizzard's raw answer under `raw`.

The Blizzard lookup needs the character at **level 10+**, logged out once since the last change, and
the Battle.net privacy option **Community Sites and Apps** turned on. If it fails, the site still
shows the model, with the gear from your last export and a default face, and says so.

## Notes

- Model data belongs to Wowhead and the game art to Blizzard. This is a small fan tool; keep it non-commercial.
- Nothing here makes up numbers: every ID is passed through from Wowhead or Blizzard, and anything missing is reported as missing.
