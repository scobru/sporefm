import { shuffle, onAir, LICENSE_URLS } from './schedule.js';

const $ = (id) => document.getElementById(id);
const audio = $('audio');
const player = $('player');
const playlists = new Map(); // channel id -> shuffled tracks
const cards = new Map();     // channel id -> card button
let current = null;          // { channel, playlist, track }

function node(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k !== null && k !== undefined && k !== ''));
  return n;
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const status = (msg) => { $('status').textContent = msg; };

async function loadPlaylist(channel) {
  if (playlists.has(channel.id)) return playlists.get(channel.id);
  const res = await fetch(`playlists/${channel.id}.json`).catch(() => null);
  const tracks = res?.ok ? (await res.json()).tracks : [];
  const pl = shuffle(tracks, channel.id);
  playlists.set(channel.id, pl);
  return pl;
}

// --- Channel grid -------------------------------------------------------------

// Channel art: a logo image when the channel has one, its emoji otherwise.
const art = (ch) => ch.logo ? node('img', { src: ch.logo, alt: '' }) : (ch.icon || '🎵');

function channelCard(ch) {
  const now = node('span', { className: 'what', textContent: 'Tuning…' });
  const btn = node('button', { type: 'button', className: 'card', onclick: () => toggleChannel(ch) },
    node('span', { className: 'card-head' },
      node('span', { className: 'icon', ariaHidden: 'true' }, art(ch)),
      node('span', { className: 'card-name', textContent: ch.name }),
      node('span', { className: 'eq', ariaHidden: 'true' }, node('i'), node('i'), node('i')),
    ),
    node('p', { className: 'card-desc', textContent: ch.description || '' }),
    node('p', { className: 'card-now' }, node('span', { className: 'label', textContent: 'On air' }), now),
  );
  btn.style.setProperty('--c', ch.color || 'var(--accent)');
  btn.setAttribute('aria-pressed', 'false');
  btn.setAttribute('aria-label', `Play ${ch.name}`);
  btn.now = now;
  cards.set(ch.id, btn);
  return node('li', {}, btn);
}

// What each channel is playing right now, for everyone: refreshed on every card.
function refreshCards(channels) {
  for (const ch of channels) {
    const pl = playlists.get(ch.id);
    const card = cards.get(ch.id);
    if (!pl || !card) continue;
    const slot = onAir(pl, Date.now());
    card.now.textContent = slot ? `${slot.track.title} — ${slot.track.artist}` : 'Off air for now';
  }
}

// --- Player -------------------------------------------------------------------

function setPlaying(playing) {
  player.classList.toggle('paused', !playing);
  for (const [id, card] of cards) {
    card.setAttribute('aria-pressed', String(playing && current?.channel.id === id));
    card.classList.toggle('paused', !playing);
  }
  $('toggle').setAttribute('aria-label', playing ? 'Pause' : 'Play');
}

function showNowPlaying(channel, track) {
  player.hidden = false;
  player.style.setProperty('--c', channel.color || 'var(--accent)');
  $('np-icon').replaceChildren(art(channel));
  $('np-channel').textContent = channel.name;
  $('np-title').textContent = track.title;
  $('np-artist').textContent = track.album ? `${track.artist} · ${track.album}` : track.artist;
  $('np-credit').replaceChildren(
    node('a', { className: 'chip', href: LICENSE_URLS[track.license] || '#', target: '_blank', rel: 'noopener', textContent: track.license.toUpperCase(), title: 'Licence' }),
    node('a', { href: track.page, target: '_blank', rel: 'noopener', textContent: `on ${track.source}` }),
  );
  $('np-duration').textContent = fmt(track.duration);
  document.title = `${track.title} · ${channel.name} · SporeFM`;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist, album: `SporeFM · ${channel.name}` });
  }
}

// Seek to wherever the shared clock says the channel is right now.
async function tune() {
  if (!current) return;
  const slot = onAir(current.playlist, Date.now());
  current.track = slot.track;
  showNowPlaying(current.channel, slot.track);
  const src = new URL(slot.track.src, location.href).href; // FreeTunes tracks are served from this site, by path
  if (audio.src !== src) audio.src = src;
  audio.currentTime = slot.offset;
  try {
    await audio.play();
    setPlaying(true);
    status('');
  } catch (e) {
    setPlaying(false);
    status(`Playback failed: ${e.message}`);
  }
}

async function toggleChannel(channel) {
  if (current?.channel.id === channel.id && !audio.paused) return pause();
  status(`Tuning in to ${channel.name}…`);
  const playlist = await loadPlaylist(channel);
  if (!playlist.length) return status(`${channel.name}: no Creative Commons tracks yet.`);
  current = { channel, playlist, track: null };
  await tune();
}

function pause() {
  audio.pause();
  setPlaying(false);
}

$('toggle').addEventListener('click', () => (audio.paused ? tune() : pause())); // resume = back to the live position
$('volume').addEventListener('input', (e) => { audio.volume = Number(e.target.value); });
audio.volume = Number($('volume').value);
audio.addEventListener('ended', tune);
audio.addEventListener('error', () => {
  // A dead source should not silence the station: move on to the next slot.
  if (current && !audio.paused) setTimeout(tune, 2000);
});
audio.addEventListener('timeupdate', () => {
  if (!current?.track) return;
  $('np-elapsed').textContent = fmt(audio.currentTime);
  $('np-bar').style.width = `${Math.min(100, (audio.currentTime / current.track.duration) * 100)}%`;
});
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => tune());
  navigator.mediaSession.setActionHandler('pause', () => pause());
}

// --- Live from Spore ----------------------------------------------------------

// Hand-listed stations from channels.json plus those Spore announced to this server.
async function renderLive(live) {
  const announced = await fetch('api/live').then(r => (r.ok ? r.json() : { stations: [] })).catch(() => ({ stations: [] }));
  const stations = [...(live?.stations || []), ...announced.stations].filter(s => s.lp2p || s.spore);
  $('live-pill').hidden = !stations.length;
  $('live-count').textContent = `${stations.length} live`;
  if (!stations.length) {
    $('live').replaceChildren(node('li', { className: 'empty', textContent: 'Nobody is broadcasting right now. Start a station in Spore and tick “List on SporeFM”.' }));
    return;
  }
  $('live').replaceChildren(...stations.map(s => node('li', {},
    node('div', { className: 'live-head' }, node('span', { className: 'dot', ariaHidden: 'true' }), s.name),
    node('p', { className: 'live-meta', textContent: [s.dj, s.genre].filter(Boolean).join(' · ') }),
    s.nowPlaying ? node('p', { className: 'live-now', textContent: `♪ ${s.nowPlaying}` }) : null,
    node('div', { className: 'live-actions' },
      s.lp2p && live.listenUrl ? node('a', { className: 'btn primary', href: `${live.listenUrl}#${s.lp2p}`, target: '_blank', rel: 'noopener', textContent: 'Listen in browser' }) : null,
      s.spore ? node('a', { className: 'btn', href: s.spore, textContent: 'Open in Spore' }) : null,
    ),
  )));
}

// --- Listener chat ------------------------------------------------------------

const chatLog = $('chat-log');
const events = new EventSource('api/chat'); // reconnects by itself
events.addEventListener('online', (e) => { $('chat-online').textContent = `· ${JSON.parse(e.data)} online`; });
events.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  const time = new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  chatLog.append(node('li', {}, node('time', { textContent: time }), node('b', { textContent: m.nick }), ` ${m.text}`));
  while (chatLog.children.length > 50) chatLog.firstChild.remove();
  chatLog.scrollTop = chatLog.scrollHeight;
});
events.addEventListener('open', () => chatLog.replaceChildren()); // the server replays history on every (re)connect
$('chat-nick').value = localStorage.getItem('sporefm-nick') || '';
$('chat-toggle').addEventListener('click', () => {
  const open = $('chat').hidden;
  $('chat').hidden = !open;
  $('chat-toggle').setAttribute('aria-expanded', String(open));
  if (open) { chatLog.scrollTop = chatLog.scrollHeight; $('chat-text').focus(); }
});
$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nick = $('chat-nick').value.trim();
  localStorage.setItem('sporefm-nick', nick);
  const res = await fetch('api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nick, text: $('chat-text').value }) }).catch(() => null);
  if (res?.ok) $('chat-text').value = '';
  else status(res?.status === 429 ? 'Slow down a little.' : 'Message not sent.');
});

async function main() {
  const config = await (await fetch('channels.json')).json();
  // Network channels (TuneCamp, FreeTunes) play one whole network, not a mix of sources: listed apart.
  $('channels').replaceChildren(...config.channels.filter(ch => !ch.network).map(channelCard));
  $('networks').replaceChildren(...config.channels.filter(ch => ch.network).map(channelCard));
  await Promise.all(config.channels.map(loadPlaylist));
  refreshCards(config.channels);
  setInterval(() => refreshCards(config.channels), 15_000);
  renderLive(config.live);
  setInterval(() => renderLive(config.live), 30_000);
}

main().catch(e => status(`Could not load SporeFM: ${e.message}`));
