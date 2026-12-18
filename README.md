# bjodfuo.github.io

My portfolio site: who I am, my Roblox projects, the Adonis Discord bot and my community's guidelines.

## How it is built

- Plain HTML on GitHub Pages. No build step and no Jekyll (`.nojekyll`).
- Bootstrap 5.3.9 and Bootstrap Icons 1.13.2 are **self-hosted** under `assets/vendor/` (MIT licences included). No CDN, analytics, ads, trackers or third-party embeds.
- Every page has a Content Security Policy meta tag: scripts, styles and fonts only from this site, no inline scripts or styles. The only outside image origins allowed are Roblox's thumbnail CDN (`tr.rbxcdn.com`, projects page) and Discord's CDN (dashboard only).
- Shared styles: `assets/css/site.css`. Shared script: `assets/js/site.js`.

## Pages

| Path | Notes |
|---|---|
| `/` | Profile and links |
| `/roblox-projects` | Rendered from `data/roblox-projects.json` |
| `/guidelines` | Discord server rules (static) |
| `/blacklist` | `noindex`; not in the sitemap |
| `/adonis/` | About the Adonis bot, with its privacy policy and terms |
| `/adonis/dashboard/` | Adonis web dashboard (`noindex`); talks to the bot's API on Render |

## Roblox project data

`.github/workflows/roblox-projects.yml` runs daily (and on demand from the Actions tab). It calls Roblox's official public APIs (`games.roblox.com`, `thumbnails.roblox.com`, `groups.roblox.com`) from GitHub's servers, sanitises the result into `data/roblox-projects.json` and commits it when it changed. Visitors' browsers only read that JSON file; no proxy is involved.

```sh
node --test "scripts/*.test.mjs"                 # offline tests (Roblox mocked)
node scripts/fetch-roblox-projects.mjs --dry-run # live fetch, print only
```

## Search Console

- Ownership: `google73b474eb9fc09c96.html` plus the two `google-site-verification` meta tags on the home page.
- `sitemap.xml` lists the public pages; `robots.txt` points to it.
