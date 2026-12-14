# 🍄 SporeFM

Creative Commons radio in the browser. Part of the [Spore](https://github.com/scobru/spore) ecosystem.

- **No audio server.** Each channel's playlist is shuffled the same way for everyone and positioned by the wall clock, so every listener hears the same song at the same second. The browser streams each file straight from where the artist published it.
- **Creative Commons only.** Tracks come from [TuneCamp](https://github.com/scobru/tunecamp) instances (`/api/catalog/full`) and are kept only if their licence is CC or public domain. A track without a licence is skipped.
- **Attribution on screen.** Title, artist, licence and a link back to the source are always shown.
- **Live from Spore.** Live Spore Radio stations are listed with a link to the browser listener (`lp2p:` invite) and a `spore:radio:` link that opens the desktop app.

SporeFM is non-commercial (no ads, no paywall), which is why NC licences are accepted.

## Configure

Edit `channels.json`:

- `channels[].tunecamp`: base URLs of TuneCamp instances (they need the per-track `license` field, TuneCamp ≥ 7.0.2).
- `live.listenUrl`: where Spore's `listen/` page is deployed.
- `live.stations`: live stations (`lp2p` invite and/or `spore:radio:<roomId>` link). Entries with neither are hidden.

## Run

Any static server works, e.g.:

```bash
python3 -m http.server 8000
```

Tests (scheduler and licence filter):

```bash
node --test
```
