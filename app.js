// Reproductor de letras: reproductor, letras, biblioteca, editor y barra de reproducción.
// Spotify está en spotify.js y Apple Music en apple.js (se cargan después de este archivo).

// Spotify solo acepta 127.0.0.1 (no "localhost"): si se abrió en localhost, pasa a 127.0.0.1
if (location.hostname === 'localhost') location.replace(location.href.replace('//localhost', '//127.0.0.1'));

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const audio = $('#audio');

let lines = [];        // [{t: segundos, text, tr}]
let current = -1;      // línea activa
let offset = 0;        // ajuste de sincronía en segundos
let source = 'local';  // 'local' | 'apple' (MusicKit) | 'musica' (app Apple Music) | 'spotify'
let music = null;      // instancia de MusicKit (apple.js)
let songName = '';     // "Artista - Canción" (para nombrar el .lrc)
let libSong = null;    // canción de la biblioteca que suena (para anterior/siguiente)

// ---------- Utilidades LRC ----------
function parseLRC(text) {
  const out = [];
  for (const row of text.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const body = row.replace(/\[[^\]]*\]/g, '');
    // palabra por palabra o letra por letra (LRC mejorado):
    // [00:12.00]<00:12.00>palabra <00:12.48>otra   ó   [00:12.00]<00:12.00>p<00:12.05>a<00:12.10>la...
    const units = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)]
      .map(m => ({ t: +m[1] * 60 + +m[2], w: m[3] })).filter(x => x.w.trim());
    const words = groupWords(units);
    const txt = body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    const extra = words.length ? { words, ...(units.length > words.length && { letters: units }) } : {};
    for (const m of stamps) out.push({ t: +m[1] * 60 + +m[2], text: txt, ...extra });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Une las partes (letras) en palabras: cada palabra toma el tiempo de su primera letra
function groupWords(units) {
  const out = [];
  let open = false;   // la última palabra sigue abierta (no terminó en espacio)
  for (const u of units) {
    if (open) out[out.length - 1].w += u.w;
    else out.push({ t: u.t, w: u.w });
    open = !/\s$/.test(u.w);
  }
  return out.map(x => ({ t: x.t, w: x.w.trim() }));
}

function fmt(t) {
  const cs = Math.round(Math.max(0, t) * 100);   // centésimas
  const m = Math.floor(cs / 6000);
  const s = ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

const toLRC = list => list.map(l => `[${fmt(l.t)}]${l.text}`).join('\n');
// Con tiempos por palabra o letra (l.units: partes con su espacio final, p. ej. "hola " o "h").
// Las partes sin marcar van pegadas a la anterior
const toWordLRC = list => list.map(l => `[${fmt(l.t)}]` + ((l.units || [])
  .map(x => (x.t == null ? '' : `<${fmt(x.t)}>`) + x.w).join('').trim() || l.text)).join('\n');

// Reloj corto para la barra: 3:07
const clock = t => {
  t = Math.max(0, Math.floor(t || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

// Une la traducción (otro .lrc con los mismos tiempos) a cada línea
function addTranslation(list, trList) {
  for (const l of list) l.tr = trList.find(x => Math.abs(x.t - l.t) < 0.05)?.text || '';
}

const TR_FILE = /\.([a-z]{2})\.lrc$/i;   // Canción.es.lrc = traducción
const WORDS_FILE = /\.palabras\.lrc$/i;  // Canción.palabras.lrc = tiempos por palabra

// ---------- Control del reproductor (local, Apple Music o Spotify) ----------
function now() {
  if (source === 'spotify') return spNow();
  if (source === 'musica') return amNow();
  return source === 'apple' && music ? music.currentPlaybackTime : audio.currentTime;
}

function duration() {
  if (source === 'spotify') return sp.dur;
  if (source === 'musica') return am.dur;
  return source === 'apple' && music ? music.currentPlaybackDuration : audio.duration || 0;
}

function isPlaying() {
  if (source === 'spotify') return sp.playing;
  if (source === 'musica') return am.playing;
  return source === 'apple' && music ? music.isPlaying : !audio.paused;
}

function seek(t) {
  if (source === 'spotify') spSeek(t);
  else if (source === 'musica') amSeek(t);
  else if (source === 'apple' && music) music.seekToTime(t);
  else audio.currentTime = t;
}

function togglePlay() {
  if (source === 'spotify') spToggle();
  else if (source === 'musica') amToggle();
  else if (source === 'apple' && music) music.isPlaying ? music.pause() : music.play();
  else if (audio.src) audio.paused ? audio.play() : audio.pause();
}

// Anterior: si ya pasaron 3 s vuelve al inicio, si no, la canción anterior
function prevTrack() {
  if (now() > 3) return seek(0);
  if (source === 'spotify') return spSkip('previous');
  if (source === 'musica') return amSkip('previous');
  if (!stepLibrary(-1)) seek(0);
}

function nextTrack() {
  if (source === 'spotify') return spSkip('next');
  if (source === 'musica') return amSkip('next');
  stepLibrary(1);
}

// Pasa a la canción vecina de la biblioteca; false si no hay
function stepLibrary(d) {
  if (source !== 'local' || !libSong) return false;
  const songs = library.filter(s => s.audio);
  const next = songs[songs.findIndex(s => s.audio === libSong.audio) + d];
  if (!next) return false;
  playFromLibrary(next);
  return true;
}
audio.onended = () => stepLibrary(1);

// ---------- Canción actual (título, artista, portada) ----------
function setTrack(title, artist = '', cover = '') {
  if (!artist && title.includes(' - ')) [artist, title] = title.split(/ - (.*)/s);
  songName = artist ? `${artist.split(', ')[0]} - ${title}` : title;
  $$('.js-title').forEach(e => (e.textContent = title || 'Sin canción'));
  $$('.js-artist').forEach(e => (e.textContent = artist));
  document.title = title ? `${title} · Reproductor de letras` : 'Reproductor de letras';
  setCover(cover);
  setHint('');
}

const setHint = msg => ($('#hint').textContent = msg);

// ---------- Color de fondo desde la portada ----------
const DEFAULT_BG = 'hsl(265 30% 36%)';
const rootStyle = document.documentElement.style;
let coverUrl = '';

function setCover(url) {
  coverUrl = url || '';
  rootStyle.setProperty('--cover', DEFAULT_BG);
  rootStyle.setProperty('--cover-img', url ? `url(${JSON.stringify(url)})` : 'none');
  document.body.classList.toggle('no-cover', !url);
  if (!url) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (img.src !== new URL(coverUrl, location.href).href) return;   // ya cambió la canción
    try { rootStyle.setProperty('--cover', coverColor(img)); } catch {}   // CORS: se queda el color por defecto
  };
  img.src = url;
}

// Color predominante (prefiere colores vivos) ajustado para que se lea texto blanco y negro encima
function coverColor(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 40;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 40, 40);
  const d = g.getImageData(0, 0, 40, 40).data;
  const groups = {};
  for (let i = 0; i < d.length; i += 4) {
    const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
    const max = Math.max(r, gr, b), min = Math.min(r, gr, b);
    if (max < 25 || min > 230) continue;            // ignora casi negro y casi blanco
    const w = 1 + (max - min) / 40;                   // peso extra a lo saturado
    const e = groups[`${r >> 5},${gr >> 5},${b >> 5}`] ??= { n: 0, r: 0, g: 0, b: 0 };
    e.n += w; e.r += r * w; e.g += gr * w; e.b += b * w;
  }
  const top = Object.values(groups).sort((a, b) => b.n - a.n)[0];
  if (!top) return DEFAULT_BG;
  let [h, sat] = rgbToHsl(top.r / top.n, top.g / top.n, top.b / top.n);
  if (sat > 0.12) sat = Math.max(sat, 0.5);         // aviva un poco, salvo grises
  // busca la luminosidad cuyo brillo real quede en un punto medio (~0.17)
  let best = 0.4, diff = 1;
  for (let l = 0.15; l <= 0.65; l += 0.01) {
    const dd = Math.abs(luminance(hslToRgb(h, sat, l)) - 0.17);
    if (dd < diff) { diff = dd; best = l; }
  }
  return `hsl(${Math.round(h * 360)} ${Math.round(sat * 100)}% ${Math.round(best * 100)}%)`;
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h, s, l) {
  const f = n => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

// brillo percibido (WCAG) de un color rgb en 0..1
const luminance = rgb => {
  const [r, g, b] = rgb.map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// ---------- Vista de letras ----------
function renderLyrics() {
  const box = $('#lyrics');
  box.innerHTML = '';
  for (const l of lines) {
    const p = document.createElement('p');
    const ws = unitsOf(l);
    if (ws) ws.forEach(x => p.append(Object.assign(document.createElement('span'), { textContent: x.w })));
    else p.textContent = mainText(l) || '♪';
    if (l.tr && trMode === 'ambas') p.append(Object.assign(document.createElement('small'), { textContent: l.tr }));
    p.onclick = () => isFinite(l.t) && seek(Math.max(0, l.t - offset));
    box.append(p);
  }
  updateMode();
}

// Tiempos por palabra de una línea, si los tiene y se está mostrando el original
const wordsOf = l => l.words && mainText(l) === l.text ? l.words : null;
// Para la vista Apple: letra por letra si existe, si no palabra por palabra
const unitsOf = l => wordsOf(l) && (l.letters || l.words.map(x => ({ t: x.t, w: x.w + ' ' })));

// Con letra (y el botón activo) se ve la letra; si no, la portada grande
function updateMode() {
  $('#player').classList.toggle('lyrics-on', showLyrics && lines.length > 0);
  $('#lyricsBtn').classList.toggle('on', showLyrics);
  current = -1;   // redibuja la línea actual
}

// ---------- Silencios largos: ícono de música ----------
const GAP_MIN = 5;   // segundos sin letra por delante para mostrar el ícono
let shownGap = false;
const lGap = Object.assign(document.createElement('div'), { className: 'gapnote', innerHTML: '<i></i><i></i><i></i><i></i>' });

// Fin aproximado de un verso: su última palabra + 1 s, o ~0.45 s por palabra
function lineEnd(l) {
  if (!l.text) return l.t;
  const w = l.words;
  return w?.length ? w[w.length - 1].t + 1 : l.t + 1 + l.text.split(/\s+/).length * 0.45;
}

// ¿Estamos en un tramo de 5 s o más sin letra? (intro, instrumental o final)
function inGap(i, t) {
  if (!lines.length || !isFinite(lines[0].t)) return false;
  const next = lines.slice(i + 1).find(l => l.text);
  const start = i < 0 ? 0 : lineEnd(lines[i]);
  const end = next ? next.t : duration() || Infinity;
  return end - start >= GAP_MIN && t >= start && t < end - 0.3;
}

// En la vista con lista va justo encima del verso que viene; en los estilos de historia, en vez del texto
function showGap(i, on) {
  shownGap = on;
  $('#player').classList.toggle('in-gap', on);
  const box = $('#lyrics');
  lGap.parentElement?.classList.remove('gaphost');
  if (!on) return lGap.remove();
  const next = box.children[i + 1];
  if (next) next.prepend(lGap);
  else box.lastElementChild?.append(lGap);
  lGap.parentElement?.classList.add('gaphost');   // sin desenfoque para que el ícono se vea nítido
  lGap.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function tick() {
  const t0 = now();
  $('#edTime').textContent = clock(t0);
  updateBar(t0);

  const t = t0 + offset;
  let i = -1;
  for (let k = 0; k < lines.length && lines[k].t <= t; k++) i = k;

  if (i !== current) {
    current = i;
    [...$('#lyrics').children].forEach((p, k) => {
      p.className = k === i ? 'now' : k < i ? 'past' : '';
    });
    // la línea actual queda un poco arriba del centro, como en Apple Music
    $('#lyrics').children[Math.max(i, 0)]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    buildKinetic(i);
    // palabras de la línea actual en la vista Apple
    const ws = unitsOf(lines[i] || {});
    const spans = ws ? $('#lyrics').children[i].querySelectorAll('span') : [];
    kWords.push(...[...spans].map((el, k) => ({ el, t: ws[k].t ?? lines[i].t })));
    showGap(i, inGap(i, t));
  } else if (inGap(i, t) !== shownGap) showGap(i, !shownGap);
  for (const w of kWords) w.el.classList.toggle('on', w.t <= t);   // aparecen palabra por palabra
  requestAnimationFrame(tick);
}

// ---------- Barra de reproducción ----------
let dragging = null;   // fracción 0..1 mientras se arrastra el progreso
let lastSec = -1, lastPlaying = null;

function updateBar(t) {
  const dur = duration();
  const frac = dragging ?? (dur ? Math.min(t / dur, 1) : 0);
  $$('.js-fill').forEach(e => (e.style.width = frac * 100 + '%'));
  const shown = dragging != null ? dragging * dur : t;
  if (Math.floor(shown) !== lastSec) {
    lastSec = Math.floor(shown);
    $$('.js-cur').forEach(e => (e.textContent = clock(shown)));
    $$('.js-left').forEach(e => (e.textContent = dur ? '-' + clock(dur - shown) : '--:--'));
  }
  const playing = isPlaying();
  if (playing !== lastPlaying) {
    lastPlaying = playing;
    $$('.js-play').forEach(e => e.classList.toggle('playing', playing));
  }
}

// Progreso: clic o arrastrar; se salta al soltar
for (const tr of $$('.js-track')) {
  const frac = e => {
    const r = tr.getBoundingClientRect();
    return Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
  };
  tr.onpointerdown = e => { tr.setPointerCapture(e.pointerId); dragging = frac(e); };
  tr.onpointermove = e => { if (dragging != null) dragging = frac(e); };
  tr.onpointerup = () => {
    if (dragging != null && duration()) seek(dragging * duration());
    dragging = null;
  };
}

$$('.js-play').forEach(b => (b.onclick = togglePlay));
$$('.js-prev').forEach(b => (b.onclick = prevTrack));
$$('.js-next').forEach(b => (b.onclick = nextTrack));
$('#thumb').onclick = () => showView('player');

// Volumen (se recuerda)
let volume = +(localStorage.getItem('vol') ?? 1);
let volBeforeMute = volume || 1;

function setVolume(v) {
  volume = v;
  localStorage.setItem('vol', v);
  $('#vol').value = v;
  $('#volBtn').classList.toggle('muted', v === 0);
  audio.volume = v;
  if (music) music.volume = v;
  if (source === 'spotify') spVolume(v);
  if (source === 'musica') amVolume(v);
}
$('#vol').oninput = e => setVolume(+e.target.value);
$('#volBtn').onclick = () => {
  if (volume) { volBeforeMute = volume; setVolume(0); } else setVolume(volBeforeMute);
};
audio.volume = volume;
$('#vol').value = volume;
$('#volBtn').classList.toggle('muted', volume === 0);

// Pantalla completa (TV)
function toggleFull() {
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) return (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  showView('player');
  const el = d.documentElement;
  const go = el.requestFullscreen || el.webkitRequestFullscreen;
  if (go) Promise.resolve(go.call(el)).catch(() => {});
}
$('#fsBtn').onclick = toggleFull;
$('.js-full').onclick = toggleFull;

// En pantalla completa la barra se esconde a los 3 s sin mover el mouse
let idleTimer;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000);
}
addEventListener('pointermove', wake);
addEventListener('keydown', wake);

// Menú ⋯
// Se abre junto al botón que lo pidió (barra de abajo o panel de la vista con letra)
function openMenu(e) {
  e.stopPropagation();
  const m = $('#menu');
  m.hidden = !m.hidden;
  if (m.hidden) return;
  const r = e.currentTarget.getBoundingClientRect();
  m.style.right = 'auto';
  m.style.left = Math.max(10, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 10)) + 'px';
  m.style.bottom = (innerHeight - r.top + 10) + 'px';
}
$('#moreBtn').onclick = openMenu;
$('.js-more').onclick = openMenu;
document.addEventListener('click', e => {
  if (!e.target.closest('#menu')) $('#menu').hidden = true;
});

$('#sizeRange').oninput = e => rootStyle.setProperty('--size', e.target.value + 'px');

function setOffset(v) {
  offset = Math.round(v * 10) / 10;
  $('#offVal').textContent = offset.toFixed(1) + 's';
}
$('#offMinus').onclick = () => setOffset(offset - 0.1);
$('#offPlus').onclick = () => setOffset(offset + 0.1);

// ---------- Pestañas ----------
function showView(id) {
  $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.view === id));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === id));
  document.body.classList.toggle('in-player', id === 'player');
  $('#menu').hidden = true;
  current = -1;
  if (id === 'editor') edEnter();   // editor.js
}
$$('nav button').forEach(b => (b.onclick = () => showView(b.dataset.view)));
document.body.classList.add('in-player');

// ---------- Tema "palabra por palabra" ----------
let kWords = [];   // [{el, t}] palabras de la línea actual y cuándo aparece cada una

// Estilos tipo historia: arma lo que se ve de la línea actual según el estilo
function buildKinetic(i) {
  const box = $('#kWords');
  // "Anterior y siguiente" necesita saber dónde estaba cada verso antes de redibujar
  const before = theme === 'contexto' ? [...box.children].map(el => ({ i: +el.dataset.i, r: el.getBoundingClientRect(), o: getComputedStyle(el).opacity, fs: parseFloat(getComputedStyle(el).fontSize) })) : [];
  box.innerHTML = '';
  box.className = '';
  kWords = [];
  const l = lines[i];
  if (theme === 'rueda') return buildWheel(box, i);
  if (theme === 'contexto') return buildContext(box, i, before);
  if (theme === 'maquina' && l) return buildTyping(box, l, i);
  $('#kTr').textContent = l?.tr || '';
  if (!l) return;
  const ws = wordsOf(l);   // tiempos reales por palabra si existen
  const words = ws ? ws.map(x => x.w) : (mainText(l) || '♪').split(/\s+/);   // en modo 'Traducida' van las palabras traducidas
  const next = lines[i + 1]?.t ?? l.t + 4;
  const step = Math.min((next - l.t) * 0.8 / words.length, 0.45);   // ritmo de aparición
  const kind = r => r === 0 ? ['m', 12] : r % 2 ? ['s', 16] : ['l', 9];   // [clase, máx. letras por fila]
  let row = null, len = 0, r = -1;
  words.forEach((w, k) => {
    if (!row || len + w.length > kind(r)[1]) {
      r++;
      len = 0;
      row = Object.assign(document.createElement('div'), { className: kind(r)[0] });
      box.append(row);
    }
    len += w.length + 1;
    const el = Object.assign(document.createElement('span'), { textContent: w });
    row.append(el);
    kWords.push({ el, t: ws?.[k].t ?? l.t + k * step });
  });
}

// Palabra por palabra: arrastrar mueve el texto; arrastrar el punto blanco cambia el tamaño
const kBox = $('#kBox');
const kPos = JSON.parse(localStorage.getItem('kPos') || '{"x":0,"y":0,"s":1}');
function applyKPos() {
  kBox.style.setProperty('--kx', kPos.x + 'px');
  kBox.style.setProperty('--ky', kPos.y + 'px');
  kBox.style.setProperty('--ks', kPos.s);
  localStorage.setItem('kPos', JSON.stringify(kPos));
}
function resetKPos() { Object.assign(kPos, { x: 0, y: 0, s: 1 }); applyKPos(); }

// Al mover: margen de 24 px con el borde del área y "imán" al centro (con guías)
const K_MARGIN = 24, K_SNAP = 14;
function placeKBox(start, box0, dx, dy) {
  const area = $('#kinetic').getBoundingClientRect();
  let x = start.x + dx, y = start.y + dy;
  // distancia del centro del texto al centro del área
  const offX = box0.left + dx + box0.width / 2 - (area.left + area.width / 2);
  const offY = box0.top + dy + box0.height / 2 - (area.top + area.height / 2);
  const snapX = Math.abs(offX) < K_SNAP, snapY = Math.abs(offY) < K_SNAP;
  if (snapX) x -= offX;
  if (snapY) y -= offY;
  // límites: el texto no se sale del área (si cabe)
  const minX = start.x + area.left + K_MARGIN - box0.left, maxX = start.x + area.right - K_MARGIN - box0.right;
  const minY = start.y + area.top + K_MARGIN - box0.top, maxY = start.y + area.bottom - K_MARGIN - box0.bottom;
  if (minX <= maxX) x = Math.min(maxX, Math.max(minX, x));
  if (minY <= maxY) y = Math.min(maxY, Math.max(minY, y));
  $('#kinetic').classList.toggle('snap-x', snapX);
  $('#kinetic').classList.toggle('snap-y', snapY);
  kPos.x = Math.round(x);
  kPos.y = Math.round(y);
}

kBox.onpointerdown = e => {
  e.preventDefault();
  if (e.target.id === 'kHome') return resetKPos();
  const sizing = e.target.id === 'kSize';
  const start = { ...kPos, cx: e.clientX, cy: e.clientY };
  const box0 = kBox.getBoundingClientRect();
  kBox.setPointerCapture(e.pointerId);
  kBox.classList.add('drag');
  kBox.onpointermove = m => {
    const dx = m.clientX - start.cx, dy = m.clientY - start.cy;
    if (sizing) kPos.s = Math.min(3, Math.max(0.4, start.s + (dx + dy) / 400));
    else placeKBox(start, box0, dx, dy);
    applyKPos();
  };
  kBox.onpointerup = () => {
    kBox.onpointermove = null;
    kBox.classList.remove('drag');
    $('#kinetic').classList.remove('snap-x', 'snap-y');
  };
};
kBox.ondblclick = resetKPos;
$('#kReset').onclick = () => { resetKPos(); $('#menu').hidden = true; };
applyKPos();

// Máquina de escribir: letra por letra con cursor parpadeando
function buildTyping(box, l, i) {
  $('#kTr').textContent = l.tr || '';
  const text = mainText(l) || '♪';
  const next = lines[i + 1]?.t ?? l.t + 4;
  const step = Math.min((next - l.t) * 0.6 / text.length, 0.07);
  // con tiempos letra por letra cada letra sale a su tiempo; si no, a ritmo parejo
  const times = wordsOf(l) && l.letters ? l.letters.flatMap(u => [...u.w].map(() => u.t)) : null;
  [...(times ? l.letters.map(u => u.w).join('').trim() : text)].forEach((c, k) => {
    const el = Object.assign(document.createElement('span'), { textContent: c });
    box.append(el);
    kWords.push({ el, t: times?.[k] ?? l.t + k * step });
  });
  box.append(Object.assign(document.createElement('i'), { className: 'cursor' }));
}

// Rueda (tragamonedas): solo se ve el verso actual; al cambiar, el anterior sale
// girando hacia arriba y el nuevo entra girando desde abajo
function buildWheel(box, i) {
  $('#kTr').textContent = lines[i]?.tr || '';
  const drum = Object.assign(document.createElement('div'), { className: 'drum' });
  for (const k of [-1, 0]) {
    const l = lines[i + k];
    if (!l) continue;
    const el = Object.assign(document.createElement('div'), { className: k ? 'wl out' : 'wl c', textContent: mainText(l) || '♪' });
    el.style.setProperty('--k', k);
    drum.append(el);
  }
  box.append(drum);
}

// Anterior, actual y siguiente: la actual grande, las otras pequeñas y tenues
// Anterior y siguiente: los versos pequeños tienen la mitad del ancho (igual que su letra),
// así se parten en los mismos renglones que tendrán en grande. Al cambiar, cada verso
// se desliza y cambia de tamaño desde donde estaba (técnica FLIP), sin reacomodarse.
function buildContext(box, i, before = []) {
  $('#kTr').textContent = lines[i]?.tr || '';
  box.className = 'ctx';
  const els = [];
  for (const [k, cls] of [[-1, 'prev'], [0, 'cur'], [1, 'next']]) {
    const l = lines[i + k];
    const el = Object.assign(document.createElement('div'), { className: cls, textContent: l ? mainText(l) || '♪' : '' });
    el.dataset.i = i + k;
    box.append(el);
    els.push(el);
  }
  for (const el of els) {
    const old = before.find(b => b.i === +el.dataset.i);
    el.style.transition = 'none';
    if (!old) {   // verso nuevo abajo: aparece suave
      el.style.transform = 'translateY(.5em)';
      el.style.opacity = 0;
      continue;
    }
    const r = el.getBoundingClientRect();
    const s = old.fs / parseFloat(getComputedStyle(el).fontSize);   // tamaño de antes / tamaño nuevo
    el.style.transform = `translateY(${old.r.top - r.top}px) scale(${s})`;
    el.style.opacity = old.o;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const el of els) { el.style.transition = el.style.transform = el.style.opacity = ''; }
  }));
}

// ---------- Estilo de letra, traducción y letra visible (se recuerdan) ----------
let theme = localStorage.getItem('estilo') || 'apple';
// Modo de letra: 'orig' (original), 'tr' (solo traducción) o 'ambas'
let trMode = localStorage.getItem('trMode') || (localStorage.getItem('showTr') === 'no' ? 'orig' : 'ambas');
const TR_NAMES = { orig: 'Original', tr: 'Traducida', ambas: 'Original y traducción' };
// Texto principal de una línea según el modo (si no hay traducción, se usa el original)
const mainText = l => (trMode === 'tr' && l.tr) || l.text;
let showLyrics = localStorage.getItem('showLyrics') !== 'no';

function applyLook() {
  const story = ['kinetico', 'maquina', 'rueda', 'contexto'];   // estilos tipo historia de Instagram
  for (const t of ['apple', 'lista']) $('#player').classList.toggle(t, t === theme);
  for (const t of story) $('#player').classList.toggle('st-' + t, t === theme);
  $('#player').classList.toggle('kinetic', story.includes(theme));
  $('#player').classList.toggle('no-tr', trMode !== 'ambas');
  $('#themeSel').value = theme;
  $('#trSel').value = trMode;
  $('#trBtn').classList.toggle('on', trMode !== 'orig');
  $('#trBtn').title = 'Letra: ' + TR_NAMES[trMode] + ' (clic para cambiar)';
  localStorage.setItem('estilo', theme);
  localStorage.setItem('trMode', trMode);
  localStorage.setItem('showLyrics', showLyrics ? 'si' : 'no');
  updateMode();
}
$('#themeSel').onchange = e => { theme = e.target.value; applyLook(); };
function setTrMode(m) {
  trMode = m;
  applyLook();
  renderLyrics();   // cambia el texto de cada línea
  if (lines.length && !lines.some(l => l.tr) && m !== 'orig') setHint('Esta canción no tiene traducción (Canción.es.lrc)');
}
// el botón va rotando: original → traducida → ambas
$('#trBtn').onclick = () => setTrMode({ orig: 'tr', tr: 'ambas', ambas: 'orig' }[trMode]);
$('#trSel').onchange = e => setTrMode(e.target.value);
$('#lyricsBtn').onclick = () => { showLyrics = !showLyrics; applyLook(); showView('player'); };
$('.js-lyrics').onclick = () => $('#lyricsBtn').click();
applyLook();

// ---------- Abrir archivos (menú ⋯) ----------
$('#files').onchange = async e => {
  // las traducciones al final, para unirlas a la letra ya cargada
  const files = [...e.target.files].sort((a, b) => TR_FILE.test(a.name) - TR_FILE.test(b.name));
  for (const file of files) {
    if (TR_FILE.test(file.name)) {
      addTranslation(lines, parseLRC(await file.text()));
      renderLyrics();
    } else if (/\.(lrc|txt)$/i.test(file.name)) {
      lines = parseLRC(await file.text());
      renderLyrics();
      if (!lines.length) setHint('Esta letra no tiene tiempos [mm:ss.xx]');
    } else {
      if (music) music.stop();
      source = 'local';
      libSong = null;
      URL.revokeObjectURL(audio.src);
      audio.src = URL.createObjectURL(file);
      setTrack(file.name.replace(/\.[^.]+$/, ''));
      audio.play().catch(() => {});
    }
  }
  e.target.value = '';   // permite volver a abrir el mismo archivo
  $('#menu').hidden = true;
  showView('player');
};

// ---------- Biblioteca (carpeta /biblioteca) ----------
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i;
let library = [];  // [{name, audio, lrc, tr, cover}]

// Lee el listado de carpeta del servidor y empareja audio, .lrc, traducción y portada por nombre
async function loadLibrary() {
  try {
    const res = await fetch('biblioteca/', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const byName = {};
    for (const a of doc.querySelectorAll('a[href]')) {
      const url = new URL(a.getAttribute('href'), res.url);
      const file = decodeURIComponent(url.pathname.split('/').pop()).normalize('NFC');
      if (/^leeme\.txt$/i.test(file)) continue;   // instrucciones de la carpeta, no es una letra
      const name = file.replace(WORDS_FILE, '').replace(TR_FILE, '').replace(/\.[^.]+$/, '');
      const item = byName[name.toLowerCase()] ??= { name };
      if (AUDIO_EXT.test(file)) Object.assign(item, { name, audio: url.href });  // se muestra el nombre del audio
      else if (WORDS_FILE.test(file)) item.words = url.href;
      else if (TR_FILE.test(file)) item.tr = url.href;
      else if (/\.lrc$/i.test(file)) item.lrc = url.href;
      else if (/\.txt$/i.test(file)) item.txt = url.href;   // letra sin sincronizar
      else if (/\.(jpe?g|png|webp)$/i.test(file)) item.cover = url.href;
    }
    library = Object.values(byName)   // incluye .lrc sin audio (para Spotify)
      .filter(s => s.audio || s.lrc || s.txt || s.words)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    renderLibrary();
  } catch {
    $('#libList').textContent = 'No se pudo leer la carpeta biblioteca. ¿Abriste la app desde http://127.0.0.1:8080?';
  }
}

// Color fijo por nombre para las canciones sin portada
const hueOf = n => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

// Cuadrícula: canciones con audio y, aparte, letras guardadas sin audio (se abren en el Editor)
function renderLibrary() {
  const q = $('#libFilter').value.trim().toLowerCase();
  const box = $('#libList');
  box.innerHTML = '';
  const match = library.filter(s => s.name.toLowerCase().includes(q));
  const groups = [['Canciones', match.filter(s => s.audio)], ['Letras guardadas', match.filter(s => !s.audio)]];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    box.append(Object.assign(document.createElement('h3'), { textContent: title }));
    for (const s of list) {
      const [song, artist] = splitName(s.name);
      const b = document.createElement('button');
      const art = Object.assign(document.createElement('span'), { className: 'art' });
      art.style.setProperty('--h', hueOf(s.name));
      if (s.cover) art.style.backgroundImage = `url(${JSON.stringify(s.cover)})`;
      const badges = Object.assign(document.createElement('span'), { className: 'badges' });
      const tags = [!s.lrc && !s.words && (s.txt ? 'sin tiempos' : 'sin letra'), s.words && 'palabra', s.tr && 'traducción'].filter(Boolean);
      for (const t of tags) badges.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: t }));
      b.append(art, Object.assign(document.createElement('span'), { className: 'name', textContent: song }),
        Object.assign(document.createElement('span'), { className: 'sub', textContent: artist }), badges);
      b.classList.toggle('playing', !!s.audio && s.audio === libSong?.audio);
      b.title = s.audio ? 'Reproducir' : 'Abrir en el Editor';
      b.onclick = () => (s.audio ? playFromLibrary(s) : edOpenItem(s));
      box.append(b);
    }
  }
  if (!box.children.length) box.textContent = library.length ? 'Sin coincidencias' : 'La carpeta biblioteca está vacía';
}

// Carga la letra (y su traducción si hay) de un elemento de la biblioteca
let lyricsItem = null;   // elemento de la biblioteca del que salió la letra actual
async function loadLyricsFor(s) {
  lyricsItem = s || null;
  const get = url => fetch(url, { cache: 'no-cache' }).then(r => r.text());
  // si hay versión palabra por palabra, se usa esa (tiene los mismos tiempos de línea)
  const src = s?.words || s?.lrc;
  lines = src ? parseLRC(await get(src)) : [];
  if (s?.tr) addTranslation(lines, parseLRC(await get(s.tr)));
  renderLyrics();
  if (src && !lines.length) setHint('Esta letra no tiene tiempos [mm:ss.xx]');
  const plain = !src && !!s?.txt;
  $('#player').classList.toggle('plain', plain);
  if (plain) {   // letra guardada sin tiempos: se muestra fija y queda lista en el Editor
    const text = await get(s.txt);
    lines = text.split(/\r?\n/).map(r => r.trim()).filter(Boolean).map(text => ({ t: Infinity, text }));
    renderLyrics();
    edOffer(text);   // editor.js: la deja lista si el editor está vacío
    setHint('Letra sin sincronizar: sincronízala en el Editor');
  }
}

// ---------- Pegar traducción (formato [mm:ss.xx] texto) ----------
$('#pasteTrBtn').onclick = () => { $('#pasteTrBox').hidden = !$('#pasteTrBox').hidden; $('#pasteTr').focus(); };
$('#saveTr').onclick = async () => {
  const text = $('#pasteTr').value.trim();
  const tr = parseLRC(text).filter(l => l.text);
  if (!lines.length || !isFinite(lines[0].t)) return alert('Primero pon una canción que tenga letra sincronizada');
  if (!tr.length) return alert('No encontré líneas con tiempo. Formato: [00:05.74] texto traducido');
  const ok = tr.filter(x => lines.some(l => Math.abs(l.t - x.t) < 0.05)).length;
  if (ok < tr.length && !confirm(`${tr.length - ok} de ${tr.length} líneas no coinciden en tiempo con la letra y no se verán. ¿Guardar igual?`)) return;
  const name = (lyricsItem?.name || songName) + '.es.lrc';
  const body = tr.map(l => `[${fmt(l.t)}] ${l.text}`).join('\n');
  let saved = await saveToLibrary(name, body);
  if (!saved && confirm(`Ya existe "${name}". ¿Reemplazarla?`)) saved = await saveToLibrary(name, body, true);
  if (!saved) return;
  addTranslation(lines, tr);
  if (trMode === 'orig') trMode = 'ambas';
  applyLook();
  renderLyrics();
  libReady = loadLibrary();
  $('#pasteTr').value = '';
  $('#pasteTrBox').hidden = true;
  $('#menu').hidden = true;
  setHint(`Traducción guardada: ${ok} líneas`);
};

// ---------- Letras guardadas en la carpeta biblioteca (base de datos local) ----------
// Guarda un archivo de letra en biblioteca/ a través de servidor.py (no sobrescribe los tuyos)
async function saveToLibrary(file, text, replace = false) {
  file = file.replace(/[\/\\:*?"<>|]/g, ' ').trim();
  try {
    const r = await fetch('biblioteca/' + encodeURIComponent(file) + (replace ? '?reemplazar=1' : ''), { method: 'PUT', body: text });
    if (!r.ok && r.status !== 409) alert(`No se pudo guardar "${file}" (error ${r.status})`);
    return r.ok;
  } catch {
    alert(`No se pudo guardar "${file}": ¿está abierto servidor.py?`);
    return false;
  }
}

// Busca en LRCLIB y guarda: sincronizada como .lrc, si solo hay texto como .txt
// Devuelve 'lrc', 'txt' o '' (no encontrada)
// (si ya se está buscando la misma canción, espera esa búsqueda en vez de repetirla)
const fetching = {};
function fetchAndStore(name, title, artist, dur) {
  return (fetching[name] ??= (async () => {
    const d = await lrclib(title, artist, dur);
    // 409 = ya existe: otra búsqueda la guardó; no se agrega un .txt de sobra
    if (d?.syncedLyrics) return (await saveToLibrary(name + '.lrc', d.syncedLyrics)) || await libHas(name + '.lrc') ? 'lrc' : '';
    if (d?.plainLyrics && await saveToLibrary(name + '.txt', d.plainLyrics)) return 'txt';
    return '';
  })().finally(() => delete fetching[name]));
}
const libHas = async f => (await fetch('biblioteca/' + encodeURIComponent(f), { method: 'HEAD', cache: 'no-cache' })).ok;

// Nota de 0 a 100 de una letra con tiempos de LRCLIB; 0 = mal armada (varios versos pegados
// en una línea, paréntesis partidos entre líneas o muy pocas líneas)
function lrcQuality(lrc) {
  const rows = parseLRC(lrc).filter(l => l.text);
  if (rows.length < 4) return 0;
  const split = rows.filter(l => (l.text.match(/\(/g) || []).length !== (l.text.match(/\)/g) || []).length).length;
  const long = rows.filter(l => l.text.length > 80).length;
  if (split > 1 || long > 1) return 0;
  return Math.min(100, rows.length * 2) - split * 10 - long * 10;
}

// "Artista - Título" -> [título, artista]
const splitName = n => { const p = n.split(' - '); return p.length > 1 ? [p.slice(1).join(' - '), p[0]] : [n, '']; };

$('#libFetch').onclick = async () => {
  const btn = $('#libFetch');
  const missing = library.filter(s => s.audio && !s.lrc && !s.txt);
  if (!missing.length) return alert('Todas las canciones ya tienen letra');
  let lrc = 0, txt = 0;
  for (const [i, s] of missing.entries()) {
    btn.textContent = `Buscando ${i + 1}/${missing.length}…`;
    const r = await fetchAndStore(s.name, ...splitName(s.name));
    if (r === 'lrc') lrc++;
    if (r === 'txt') txt++;
  }
  btn.textContent = 'Buscar letras que faltan';
  libReady = loadLibrary();
  alert(`Sincronizadas: ${lrc} · Solo texto (para sincronizar): ${txt} · No encontradas: ${missing.length - lrc - txt}`);
};

async function playFromLibrary(s) {
  if (music) music.stop();
  source = 'local';
  libSong = s;
  audio.src = s.audio;
  setTrack(s.name, '', s.cover);
  renderLibrary();
  showView('player');
  audio.play().catch(() => {});
  await loadLyricsFor(s);
  if (s.lrc || s.txt) return;
  // sin letra: se busca en LRCLIB y se guarda en la carpeta para la próxima vez
  setHint('Buscando letra en LRCLIB…');
  const r = await fetchAndStore(s.name, ...splitName(s.name), audio.duration);
  if (libSong !== s) return;   // ya cambió de canción
  await (libReady = loadLibrary());
  const nuevo = library.find(x => x.audio === s.audio);
  setHint('');
  if (nuevo) { libSong = nuevo; await loadLyricsFor(nuevo); }
  if (!r) setHint('No encontré la letra: pégala en Palabras o en el Editor');
}

$('#libFilter').oninput = renderLibrary;
let libReady = loadLibrary();   // promesa: Spotify la espera antes de buscar letras
$('#libRefresh').onclick = () => (libReady = loadLibrary());

// ---------- Utilidades para el editor (editor.js) ----------
// Busca la letra en lrclib.net (gratis, sin cuenta). Devuelve {plainLyrics, syncedLyrics} o null
async function lrclib(title, artist, dur) {
  title = title.replace(/\s+-\s+.*(remaster|version|remix|edit|live|mono|stereo).*$/i, '').trim();
  const q = { track_name: title, artist_name: artist };
  try {
    let exact = null;
    if (dur) {
      const r = await fetch('https://lrclib.net/api/get?' + new URLSearchParams({ ...q, duration: Math.round(dur) }));
      if (r.ok) exact = await r.json();
      if (exact?.syncedLyrics && lrcQuality(exact.syncedLyrics) > 0) return exact;
    }
    // si la exacta no trae tiempos (o vienen mal armados), se busca la mejor versión con tiempos
    const list = await (await fetch('https://lrclib.net/api/search?' + new URLSearchParams(artist ? q : { q: title }))).json();
    const good = list.filter(x => x.syncedLyrics && lrcQuality(x.syncedLyrics) > 0)
      .sort((a, b) => lrcQuality(b.syncedLyrics) - lrcQuality(a.syncedLyrics) || Math.abs(a.duration - dur) - Math.abs(b.duration - dur));
    // sin una buena con tiempos: mejor solo el texto (para sincronizarla en el Editor)
    const plain = [exact, ...list].find(x => x?.plainLyrics);
    return good[0] || (plain && { plainLyrics: plain.plainLyrics }) || null;
  } catch {
    return null;
  }
}

function download(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Atajos de teclado ----------
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    $('#menu').hidden = true;
    if (document.fullscreenElement) document.exitFullscreen();   // Esc sale de pantalla completa
    else if (document.webkitFullscreenElement) document.webkitExitFullscreen();
  }
  if (e.target.matches?.('input, textarea, select')) return;
  // Espacio con un botón enfocado lo volvería a pulsar (p. ej. "Cargar letra" borraría lo marcado)
  if (e.code === 'Space' && e.target.matches?.('button')) e.target.blur();
  const inEditor = $('#editor').classList.contains('active');
  if (inEditor) return editorKey(e);   // editor.js
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.code === 'KeyF') toggleFull();
});

requestAnimationFrame(tick);   // empieza después de cargar todos los archivos
