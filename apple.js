// Apple Music con MusicKit JS v3 (necesita developer token y suscripción). Aún sin probar con cuenta real.
// Usa funciones de app.js (setTrack, showView...).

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
