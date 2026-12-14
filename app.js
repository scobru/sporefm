import { shuffle, onAir, LICENSE_URLS } from './schedule.js';

const $ = (id) => document.getElementById(id);
const audio = $('audio');
const playlists = new Map(); // channel id -> shuffled tracks
let current = null; // { channel, playlist }

function node(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

async function loadPlaylist(channel) {
  if (playlists.has(channel.id)) return playlists.get(channel.id);
  const res = await fetch(`playlists/${channel.id}.json`);
  const tracks = res.ok ? (await res.json()).tracks : [];
  const pl = shuffle(tracks, channel.id);
  playlists.set(channel.id, pl);
  return pl;
}

function showNowPlaying(channel, track) {
  $('player').hidden = false;
  $('np-channel').textContent = channel.name;
  $('np-title').textContent = track.title;
  $('np-artist').textContent = `${track.artist}${track.album ? ' — ' + track.album : ''}`;
  $('np-credit').replaceChildren(
    'Licence: ',
    node('a', { href: LICENSE_URLS[track.license] || '#', target: '_blank', rel: 'noopener', textContent: track.license.toUpperCase() }),
    ' · Source: ',
    node('a', { href: track.page, target: '_blank', rel: 'noopener', textContent: track.source }),
  );
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist, album: `SporeFM · ${channel.name}` });
  }
}

// Seek to wherever the shared clock says the channel is right now.
async function tune() {
  if (!current) return;
  const slot = onAir(current.playlist, Date.now());
  showNowPlaying(current.channel, slot.track);
  if (audio.src !== slot.track.src) audio.src = slot.track.src;
  audio.currentTime = slot.offset;
  try { await audio.play(); } catch (e) { $('status').textContent = `Playback failed: ${e.message}`; }
}

async function play(channel) {
  $('status').textContent = `Tuning in to ${channel.name}…`;
  const playlist = await loadPlaylist(channel);
  if (!playlist.length) {
    $('status').textContent = `${channel.name}: no Creative Commons tracks found.`;
    return;
  }
  $('status').textContent = '';
  current = { channel, playlist };
  await tune();
}

audio.addEventListener('ended', tune);
audio.addEventListener('error', () => {
  // A dead source should not silence the station: skip to the next slot.
  if (current) setTimeout(tune, 2000);
});
$('stop').addEventListener('click', () => { current = null; audio.pause(); $('player').hidden = true; });

// Hand-listed stations from channels.json plus those Spore announced to this server.
async function renderLive(live) {
  const list = $('live');
  const announced = await fetch('api/live').then(r => (r.ok ? r.json() : { stations: [] })).catch(() => ({ stations: [] }));
  const stations = [...(live?.stations || []), ...announced.stations].filter(s => s.lp2p || s.spore);
  if (!stations.length) {
    list.replaceChildren(node('li', { textContent: 'No live stations right now.' }));
    return;
  }
  list.replaceChildren(...stations.map(s => node('li', {},
    node('strong', { textContent: s.name }),
    node('span', { textContent: ` · ${[s.dj, s.genre].filter(Boolean).join(' · ')} ` }),
    s.nowPlaying ? node('p', { textContent: `♪ ${s.nowPlaying}` }) : '',
    s.lp2p && live.listenUrl ? node('a', { href: `${live.listenUrl}#${s.lp2p}`, target: '_blank', rel: 'noopener', textContent: 'Listen in browser' }) : '',
    s.lp2p && live.listenUrl && s.spore ? ' ' : '',
    s.spore ? node('a', { href: s.spore, textContent: 'Open in Spore' }) : '',
  )));
}

async function main() {
  const config = await (await fetch('channels.json')).json();
  $('channels').replaceChildren(...config.channels.map(ch => node('li', {},
    node('button', { type: 'button', textContent: `▶ ${ch.name}`, onclick: () => play(ch) }),
    node('p', { textContent: ch.description || '' }),
  )));
  renderLive(config.live);
  setInterval(() => renderLive(config.live), 30_000);
}

main().catch(e => { $('status').textContent = `Could not load SporeFM: ${e.message}`; });
