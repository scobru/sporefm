# 🍄 SporeFM

Creative Commons radio in the browser. Part of the [Spore](https://github.com/scobru/spore) ecosystem.

- **No audio server.** Each channel's playlist is shuffled the same way for everyone and positioned by the wall clock, so every listener hears the same song at the same second. The browser streams each file straight from where the artist published it (FreeTunes, on Freenet, is the one exception: see below).
- **Creative Commons only.** Tracks are kept only if their licence is CC or public domain; a track without a licence is skipped.
- **Attribution on screen.** Title, artist, licence and a link back to the source are always shown.
- **Live from Spore.** Spore clients with *List on SporeFM* ticked announce their station to `POST /api/live` every 30s; the page lists them (`GET /api/live`) with a `spore:radio:` link that opens the desktop app and, when the station runs in libp2p mode and `live.listenUrl` is set, a link to Spore's browser listener. A station drops off 90s after its last announce.
- **Short links.** `/r/<room>` opens a station in Spore's browser listener, which asks `GET /api/live/<room>` for its current invite, so the link stays the same from one broadcast to the next. Stations that don't want to be on the public list announce to `POST /api/unlisted` instead. A room belongs to the install that first announced it, for 180 days after its last use (hashes in `playlists/.live-owners.json`: keep that volume).
- **Home of Spore's web pages.** The Docker image also builds Spore's landing page and browser radio listener from [scobru/spore](https://github.com/scobru/spore) and serves them at `/spore/` and `/listen/` (build arg `SPORE_REF`, default `main`). Rebuild the image to pick up Spore changes. Announces are rate-limited per IP.

SporeFM is non-commercial (no ads, no paywall), which is why NC licences are accepted. If that ever changes, remove them from `ALLOWED_LICENSES` in `schedule.js`.

## Sources

| type | needs | notes |
|------|-------|-------|
| `tunecamp-network` | `directory` (default `https://www.tunecamp.org`) | every instance the tunecamp.org crawler finds |
| `tunecamp` | `url` | TuneCamp ≥ 7.0.2 (per-track `license` in `/api/catalog/full`) |
| `archive` | `query`, `items`, `primary` | Internet Archive, e.g. `collection:netlabels AND subject:ambient`; `primary: true` keeps only items whose first subject tag is one of the query's genres |
| `freetunes` | none | [FreeTunes](https://github.com/scobru/freetunes) on Freenet, through the node at `FREENET_WS` (see below) |
| `ccmixter` | `tags`, `limit` | ccMixter query API |
| `jamendo` | `tags`/`search`, `limit` | `JAMENDO_CLIENT_ID` env var (free at devportal.jamendo.com) |
| `openverse` | `q`, `limit` (≤ 20) | anonymous API is rate-limited |

The server fetches every source at startup and every `REFRESH_HOURS` (default 6), and writes `playlists/<channel>.json`. A source that fails is skipped; a channel whose sources all fail keeps its previous playlist.

## FreeTunes

FreeTunes keeps everything on Freenet, so SporeFM needs a Freenet node's WebSocket API: set `FREENET_WS` (e.g. `ws://srv-captain--radica:7509/v1/contract/command`). Without it the FreeTunes channel is skipped like any failing source.

The provider lists the releases in FreeTunes' directory (not removed, not blocklisted, no copyright report) and keeps the Creative Commons and public-domain ones. Their audio is split into Freenet contracts, which a browser cannot read, so this is the one channel SporeFM serves itself: `/freetunes/<release>/<track>.mp3` joins the track's slices from the node, with byte ranges for seeking and a small in-memory cache. Only tracks from the last build are served.

The node can be the one already running next to another app on the same CapRover (e.g. Radica's attester). On that app set `FREENET_WS_API_ADDRESS=0.0.0.0` and `FREENET_ALLOWED_HOST=srv-captain--<app>`, and do not map port 7509 or give it a domain: anything that reaches that port controls the node. CapRover apps reach each other at `srv-captain--<app>` on the internal network, whose private addresses the node accepts by default.

Optional: `FT_DIRECTORY`, `FT_REPORTS` (contract ids, default FreeTunes' published ones), `FT_APP_URL` (where track links point).

## Configure

Edit `channels.json`: `channels[].sources`, `live.listenUrl` (where Spore's `listen/` page is served; `/listen/` in the Docker image) and `live.stations`.

## Run

Docker Compose:

```bash
JAMENDO_CLIENT_ID=yourid docker compose up -d
```

SporeFM is then on http://localhost:8080.

CapRover: create an app, set the env vars (`JAMENDO_CLIENT_ID`, optional `REFRESH_HOURS`), add a persistent directory at `/app/playlists`, then deploy this repo (`captain-definition` is included):

```bash
caprover deploy
```

Without Docker (Node ≥ 22):

```bash
PORT=8080 node server.mjs
```

Tests:

```bash
node --test
```
