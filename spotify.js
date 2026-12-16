// Spotify en modo acompañante: lee qué suena y en qué segundo (Web API con PKCE, sin servidor)
// y muestra el .lrc de la biblioteca. Usa funciones de app.js (setTrack, loadLyricsFor, showView...).

// Client ID de tu app de Spotify (no es secreto: con PKCE no se usa el client secret).
// Se puede cambiar en la pestaña Spotify; lo que pegues ahí tiene prioridad.
const SP_CLIENT_ID = '0d1b110e606f45a1b04adc29035e8221';
const spClientId = () => localStorage.getItem('spClient') || SP_CLIENT_ID;

const SP_SCOPES = 'user-read-currently-playing user-read-playback-state user-modify-playback-state';
const spRedirect = location.origin + location.pathname;
let sp = { pos: 0, at: 0, dur: 0, playing: false, id: null };  // último estado leído de Spotify
let spTimer = null;

const spStatus = msg => ($('#spStatus').textContent = msg);
const spAuth = () => JSON.parse(localStorage.getItem('spAuth') || 'null');
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Paso 1: ir a Spotify a pedir permiso
async function spLogin() {
  const id = $('#spClient').value.trim() || SP_CLIENT_ID;
  // solo se guarda si es distinto al fijo (así un cambio en el código siempre aplica)
  if (id === SP_CLIENT_ID) localStorage.removeItem('spClient');
  else localStorage.setItem('spClient', id);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('spVerifier', verifier);
  location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: spRedirect,
    code_challenge_method: 'S256', code_challenge: challenge, scope: SP_SCOPES
  });
}

// Pide o renueva el token y lo guarda
async function spToken(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: spClientId(), ...params })
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error_description || d.error);
  const tok = {
    access: d.access_token,
    refresh: d.refresh_token || spAuth()?.refresh,
    exp: Date.now() + (d.expires_in - 60) * 1000
  };
  localStorage.setItem('spAuth', JSON.stringify(tok));
  return tok;
}

async function spApi(path, opts = {}) {
  let tok = spAuth();
  if (!tok) throw new Error('no conectado');
  if (Date.now() > tok.exp) tok = await spToken({ grant_type: 'refresh_token', refresh_token: tok.refresh });
  const res = await fetch('https://api.spotify.com/v1' + path, {
    ...opts, headers: { Authorization: 'Bearer ' + tok.access }
  });
  if (res.status === 401) localStorage.removeItem('spAuth');
  if (!res.ok) throw new Error(`Spotify respondió ${res.status}`);
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

// Posición estimada: lo último que dijo Spotify + el tiempo transcurrido desde entonces
const spNow = () => sp.pos + (sp.playing ? (performance.now() - sp.at) / 1000 : 0);

function spFollow() {
  if (!spAuth()) return spStatus('Primero conecta Spotify');
  if (music) music.stop();
  audio.pause();
  source = 'spotify';
  libSong = null;
  localStorage.setItem('spFollow', 'si');   // al abrir la app se vuelve a seguir sola
  sp.id = null;   // fuerza a cargar la letra de la canción actual
  clearInterval(spTimer);
  spPoll();
  spTimer = setInterval(spPoll, 2000);
  showView('player');
}

async function spPoll() {
  if (source !== 'spotify') {   // se eligió otra fuente: no seguir Spotify al volver a abrir
    localStorage.removeItem('spFollow');
    return clearInterval(spTimer);
  }
  try {
    const t0 = performance.now();
    const d = await spApi('/me/player/currently-playing');
    if (!d?.item) {
      sp.playing = false;
      return spStatus('Spotify no está reproduciendo ninguna canción');
    }
    // se toma la mitad del viaje de la petición como momento de la lectura
    sp = { ...sp, pos: d.progress_ms / 1000, at: (t0 + performance.now()) / 2,
           dur: d.item.duration_ms / 1000, playing: d.is_playing };
    if (d.item.id !== sp.id) {
      sp.id = d.item.id;
      await spLoadTrack(d.item);
    }
    spStatus(`${d.is_playing ? '▶' : '❚❚'} ${songName}`);
  } catch (e) {
    if (!spAuth()) {   // la sesión venció o se revocó: dejar de intentar
      clearInterval(spTimer);
      localStorage.removeItem('spFollow');
      source = 'local';
      setHint('La sesión de Spotify venció: pulsa "Conectar Spotify" en la pestaña Spotify');
      return spStatus('Sesión vencida: pulsa "Conectar Spotify"');
    }
    spStatus('Error: ' + e.message);
  }
}

// Quita tildes, paréntesis y signos para comparar nombres
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Busca el .lrc: primero "Artista - Canción", luego solo "Canción" (sin " - Remastered" etc.)
function findLyrics(item) {
  const withLrc = library.filter(s => s.lrc || s.txt);   // también letras guardadas sin tiempos
  const titles = [norm(item.name), norm(item.name.split(' - ')[0])];
  const artists = item.artists.map(a => norm(a.name));
  const endsWithTitle = s => titles.some(t => norm(s.name) === t || norm(s.name).endsWith(' ' + t));
  return withLrc.find(s => endsWithTitle(s) && artists.some(a => norm(s.name).startsWith(a)))
      || withLrc.find(s => titles.includes(norm(s.name)));
}

// stillHere: dice si esa canción sigue sonando (también lo usa el acompañante de Apple Music)
async function spLoadTrack(item, stillHere = () => sp.id === item.id) {
  setTrack(item.name, item.artists.map(a => a.name).join(', '), item.album?.images?.[0]?.url);
  await libReady;
  const s = findLyrics(item);
  await loadLyricsFor(s);
  if (s) return;
  // Sin .lrc propio: se busca la letra sincronizada en LRCLIB (gratis, sin cuenta)
  setHint('Buscando letra en LRCLIB…');
  const name = songName;
  const r = await fetchAndStore(name, item.name, item.artists[0].name, item.duration_ms / 1000);
  if (!stillHere()) return;   // ya cambió de canción
  await (libReady = loadLibrary());   // queda guardada en biblioteca/: la próxima vez es local
  const s2 = findLyrics(item) || library.find(x => x.name === name.replace(/[\/\\:*?"<>|]/g, ' ').trim());
  setHint('');
  await loadLyricsFor(s2);
  if (!r) setHint(`No encontré la letra de "${songName}". Puedes hacerla en el Editor`);
}


async function spToggle() {
  sp = { ...sp, pos: spNow(), at: performance.now(), playing: !sp.playing };
  try { await spApi(sp.playing ? '/me/player/play' : '/me/player/pause', { method: 'PUT' }); }
  catch (e) { spStatus('No se pudo pausar/reanudar: ' + e.message); }
}

async function spSeek(t) {
  sp = { ...sp, pos: t, at: performance.now() };
  try { await spApi('/me/player/seek?position_ms=' + Math.round(t * 1000), { method: 'PUT' }); }
  catch (e) { spStatus('No se pudo saltar: ' + e.message); }
}

// dir: 'next' | 'previous'
async function spSkip(dir) {
  try {
    await spApi('/me/player/' + dir, { method: 'POST' });
    setTimeout(spPoll, 500);   // lee la nueva canción enseguida
  } catch (e) { spStatus('No se pudo cambiar de canción: ' + e.message); }
}

// El volumen se envía 0.3 s después de soltar el control, para no saturar a Spotify
let spVolTimer;
function spVolume(v) {
  clearTimeout(spVolTimer);
  spVolTimer = setTimeout(() => {
    spApi('/me/player/volume?volume_percent=' + Math.round(v * 100), { method: 'PUT' })
      .catch(e => spStatus('Este dispositivo no permite cambiar el volumen (' + e.message + ')'));
  }, 300);
}

$('#spLogin').onclick = spLogin;
$('#spFollow').onclick = spFollow;
$('#spLogout').onclick = () => {
  localStorage.removeItem('spAuth');
  localStorage.removeItem('spFollow');
  if (source === 'spotify') source = 'local';
  clearInterval(spTimer);
  spStatus('Desconectado');
};

// Al volver de Spotify con ?code=... se cambia por el token
(async () => {
  $('#spClient').value = spClientId();
  $('#spRedirect').textContent = spRedirect;
  const q = new URLSearchParams(location.search);
  if (q.has('error')) spStatus('Spotify rechazó el permiso: ' + q.get('error'));
  if (!q.has('code')) {
    if (!spAuth()) return;
    spStatus('Conectado ✔');
    if (localStorage.getItem('spFollow')) spFollow();   // ya estabas siguiendo Spotify
    return;
  }
  history.replaceState(null, '', location.pathname);
  try {
    await spToken({
      grant_type: 'authorization_code', code: q.get('code'),
      redirect_uri: spRedirect, code_verifier: sessionStorage.getItem('spVerifier')
    });
    spStatus('Conectado ✔');
    spFollow();
  } catch (e) {
    showView('spotify');
    spStatus('Error al conectar: ' + e.message);
  }
})();
