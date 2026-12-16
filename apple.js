// Apple Music, de dos formas:
// 1) Acompañante (como Spotify): servidor.py lee qué suena en la app Apple Music de su equipo
//    (Mac o Windows) y aquí se muestra la letra. No necesita cuenta de desarrollador.
// 2) MusicKit JS v3 (más abajo): suena en el navegador; necesita developer token. Sin probar.
// Usa funciones de app.js y spotify.js (setTrack, spLoadTrack, showView...).

// ---------- 1) Acompañante de la app Apple Music ----------
let am = { pos: 0, at: 0, dur: 0, playing: false, id: null };  // último estado leído
let amTimer = null;
const amStatus = msg => ($('#amFollowStatus').textContent = msg);

// Posición estimada: lo último que dijo la app + el tiempo pasado desde entonces
const amNow = () => am.pos + (am.playing ? (performance.now() - am.at) / 1000 : 0);

async function amCmd(cmd, v = 0) {
  const r = await fetch(`/api/musica?cmd=${cmd}&v=${v}`, { method: 'POST' });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error);
}

function amFollow() {
  if (music) music.stop();
  audio.pause();
  source = 'musica';
  libSong = null;
  localStorage.setItem('amFollow', 'si');   // al abrir la página se vuelve a seguir sola
  am.id = null;   // fuerza a cargar la letra de la canción actual
  clearInterval(amTimer);
  amPoll();
  amTimer = setInterval(amPoll, 1500);
  showView('player');
}

async function amPoll() {
  if (source !== 'musica') {   // se eligió otra fuente
    localStorage.removeItem('amFollow');
    return clearInterval(amTimer);
  }
  try {
    const t0 = performance.now();
    const d = await (await fetch('/api/musica')).json();
    if (!d.ok) {
      am.playing = false;
      return amStatus(d.error);
    }
    am = { ...am, pos: d.pos, at: (t0 + performance.now()) / 2, dur: d.dur, playing: d.playing };
    if (d.id !== am.id) {
      am.id = d.id;
      const id = d.id;
      // mismo formato que una canción de Spotify, para reusar la búsqueda de letra
      const item = { id, name: d.title, duration_ms: d.dur * 1000,
        artists: d.artist.split(/\s*(?:,|&| feat\.? | ft\.? )\s*/i).filter(Boolean).map(name => ({ name })) };
      if (!item.artists.length) item.artists = [{ name: '' }];
      await spLoadTrack(item, () => am.id === id);
      amCover(d, id);
    }
    amStatus(`${d.playing ? '▶' : '❚❚'} ${songName}`);
  } catch (e) {
    amStatus('No se pudo leer la app (¿está corriendo servidor.py?): ' + e.message);
  }
}

// La app no da la portada: se busca en el catálogo público de iTunes (sin cuenta)
async function amCover(d, id) {
  try {
    const q = new URLSearchParams({ term: `${d.artist} ${d.title}`, entity: 'song', limit: 5 });
    const res = (await (await fetch('https://itunes.apple.com/search?' + q)).json()).results || [];
    // tiene que coincidir el artista: si no, mejor sin portada que con la de otra canción
    const hit = res.find(r => norm(r.artistName).includes(norm(d.artist.split(/,|&/)[0]))
                           && norm(r.trackName).startsWith(norm(d.title)));
    if (hit && am.id === id) setCover(hit.artworkUrl100.replace('100x100', '600x600'));
  } catch {}
}

async function amToggle() {
  am = { ...am, pos: amNow(), at: performance.now(), playing: !am.playing };
  try { await amCmd('playpause'); } catch (e) { amStatus('No se pudo pausar/reanudar: ' + e.message); }
}

async function amSeek(t) {
  am = { ...am, pos: t, at: performance.now() };
  try { await amCmd('seek', t); } catch (e) { amStatus('No se pudo saltar: ' + e.message); }
}

async function amSkip(dir) {
  try {
    await amCmd(dir);
    setTimeout(amPoll, 400);   // lee la nueva canción enseguida
  } catch (e) { amStatus('No se pudo cambiar de canción: ' + e.message); }
}

let amVolTimer;
function amVolume(v) {
  clearTimeout(amVolTimer);
  amVolTimer = setTimeout(() => amCmd('volume', v).catch(() => {}), 300);
}

$('#amFollow').onclick = amFollow;
if (localStorage.getItem('amFollow')) amFollow();   // ya estabas siguiendo Apple Music

// ---------- 2) MusicKit JS ----------

try { $('#amToken').value = localStorage.getItem('amToken') || ''; } catch {}

function loadMusicKit() {
  return new Promise((ok, fail) => {
    if (window.MusicKit) return ok();
    document.addEventListener('musickitloaded', ok, { once: true });
    const s = document.createElement('script');
    s.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
    s.onerror = () => fail(new Error('No se pudo cargar MusicKit'));
    document.head.append(s);
  });
}

$('#amConnect').onclick = async () => {
  const token = $('#amToken').value.trim();
  if (!token) return ($('#amStatus').textContent = 'Falta el token');
  try { localStorage.setItem('amToken', token); } catch {}

  try {
    $('#amStatus').textContent = 'Conectando...';
    await loadMusicKit();
    music = await MusicKit.configure({
      developerToken: token,
      app: { name: 'Reproductor de letras', build: '0.1' }
    });
    music.volume = volume;
    await music.authorize();
    $('#amStatus').textContent = 'Conectado ✔';
  } catch (err) {
    console.error(err);
    $('#amStatus').textContent = 'Error: ' + (err.message || err);
  }
};

$('#amSearch').onclick = async () => {
  if (!music) return ($('#amStatus').textContent = 'Conéctate primero');
  const term = $('#amQuery').value.trim();
  if (!term) return;

  const res = await music.api.music('/v1/catalog/{{storefrontId}}/search', {
    term, types: 'songs', limit: 10
  });
  const songs = res.data.results.songs?.data || [];
  const box = $('#amResults');
  box.innerHTML = '';

  for (const s of songs) {
    const a = s.attributes;
    const div = document.createElement('div');
    div.textContent = `${a.name} — ${a.artistName}`;
    div.onclick = async () => {
      audio.pause();
      source = 'apple';
      libSong = null;
      await music.setQueue({ song: s.id });
      await music.play();
      setTrack(a.name, a.artistName, a.artwork?.url.replace('{w}', 600).replace('{h}', 600));
      lines = [];
      renderLyrics();
      setHint('Abre su .lrc desde el menú ⋯ de la barra');
      showView('player');
    };
    box.append(div);
  }
  if (!songs.length) box.textContent = 'Sin resultados';
};
