# 🍄 SporeFM

Creative Commons radio in the browser. Part of the [Spore](https://github.com/scobru/spore) ecosystem.

- **No audio server.** Each channel's playlist is shuffled the same way for everyone and positioned by the wall clock, so every listener hears the same song at the same second. The browser streams each file straight from where the artist published it.
- **Creative Commons only.** Tracks are kept only if their licence is CC or public domain; a track without a licence is skipped.
- **Attribution on screen.** Title, artist, licence and a link back to the source are always shown.
- **Live from Spore.** Spore clients with *List on SporeFM* ticked announce their station to `POST /api/live` every 30s; the page lists them (`GET /api/live`) with a `spore:radio:` link that opens the desktop app and, when the station runs in libp2p mode and `live.listenUrl` is set, a link to Spore's browser listener. A station drops off 90s after its last announce.
- **Home of Spore's web pages.** The Docker image also builds Spore's landing page and browser radio listener from [scobru/spore](https://github.com/scobru/spore) and serves them at `/spore/` and `/listen/` (build arg `SPORE_REF`, default `main`). Rebuild the image to pick up Spore changes. Only the install that first listed a room may update or unlist it; announces are rate-limited per IP.

SporeFM is non-commercial (no ads, no paywall), which is why NC licences are accepted. If that ever changes, remove them from `ALLOWED_LICENSES` in `schedule.js`.

## Sources

| type | needs | notes |
|------|-------|-------|
| `tunecamp-network` | `directory` (default `https://www.tunecamp.org`) | every instance the tunecamp.org crawler finds |
| `tunecamp` | `url` | TuneCamp ≥ 7.0.2 (per-track `license` in `/api/catalog/full`) |
| `archive` | `query`, `items` | Internet Archive, e.g. `collection:netlabels AND subject:ambient` |
| `ccmixter` | `tags`, `limit` | ccMixter query API |
| `jamendo` | `tags`/`search`, `limit` | `JAMENDO_CLIENT_ID` env var (free at devportal.jamendo.com) |
| `openverse` | `q`, `limit` (≤ 20) | anonymous API is rate-limited |

The server fetches every source at startup and every `REFRESH_HOURS` (default 6), and writes `playlists/<channel>.json`. A source that fails is skipped; a channel whose sources all fail keeps its previous playlist.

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
