// Editor de letras (estilo Musixmatch): Texto, Sincronizar (línea, palabra o letra) y Traducción.
// Guarda en biblioteca/: Canción.lrc (por línea, para Musixmatch), Canción.palabras.lrc (por
// palabra o letra) y Canción.es.lrc (traducción). Usa funciones de app.js (now, seek, fmt...).

let ed = [];            // [{t|null, text, tr, units|null, kind}]  text '' = separación entre estrofas
let edName = '';        // "Artista - Canción" de la letra que está en el editor
let edPane = 'texto';   // 'texto' | 'sync' | 'tr'
let edMode = 'linea';   // 'linea' | 'palabra' | 'letra'
let edCur = 0, edUnit = 0;   // lo que toca marcar: línea y palabra/letra
let edSel = null;       // último tiempo marcado o elegido {i, k} (k = -1: la línea)
let edDirty = false;    // hay cambios sin guardar
let edSeen = '';        // última canción que el editor cargó sola
let edPlain = null;     // {name, text}: letra sin tiempos guardada en .txt (la ofrece app.js)

const edNameNow = () => lyricsItem?.name || songName;
const hasText = l => !!l.text;
// La línea empieza con la primera palabra marcada (la de menor tiempo)
function lineStart(l) {
  const ts = (l.units || []).map(u => u.t).filter(t => t != null);
  if (ts.length) l.t = Math.min(...ts);
}
function edChanged() { edDirty = true; $('#edState').textContent = 'Sin guardar'; }

// ---------- Cargar ----------
// Al abrir el editor: si está vacío (o es de otra canción y no hay cambios), trae la de la canción
function edEnter() {
  const name = edNameNow();
  if (name && name !== edSeen && !edDirty) { edSeen = name; edLoad(); }
  else if (name && name !== edName && edName) $('#edState').textContent = `Suena otra canción · Cargar de la canción para cambiar`;
  edHead();
  edRender();
}

// Encabezado: la canción de la letra que se edita (puede no ser la que suena)
function edHead() {
  const [title, artist] = edName ? splitName(edName) : ['Sin canción', ''];
  $('#edTitle').textContent = title;
  $('#edArtist').textContent = artist;
  const item = library.find(s => s.name === edName);
  const cover = edName === edNameNow() ? coverUrl : item?.cover;
  $('#edArt').style.backgroundImage = cover ? `url(${JSON.stringify(cover)})` : '';
  $('#edArt').style.backgroundColor = cover ? '' : `hsl(${hueOf(edName)} 45% 35%)`;
}

// Letra que app.js encontró sin tiempos (.txt): se usa si el editor no tiene nada
function edOffer(text) { edPlain = { name: edNameNow(), text }; }

function edLoad() {
  if (edDirty && !confirm('Se perderán los cambios sin guardar del editor. ¿Cargar la letra de la canción?')) return;
  edName = edNameNow();
  edSeen = songName ? edNameNow() : edSeen;
  if (edPlain?.name === edName) edFromText(edPlain.text);
  else ed = lines.map(l => ({
    t: isFinite(l.t) ? l.t : null, text: l.text, tr: l.tr || '',
    units: l.letters ? l.letters.map(u => ({ ...u })) : l.words ? l.words.map((x, k, a) => ({ t: x.t, w: x.w + (k < a.length - 1 ? ' ' : '') })) : null,
    kind: l.letters ? 'letra' : 'palabra',
  }));
  // idioma de la traducción según el archivo (Canción.en.lrc)
  const lang = lyricsItem?.tr?.match(/\.([a-z]{2})\.lrc$/i)?.[1];
  if (lang && $(`#trLang option[value=${lang}]`)) $('#trLang').value = lang;
  edDirty = false;
  $('#edState').textContent = ed.length ? '' : 'Sin letra: escríbela, pégala o búscala en LRCLIB';
  edCur = Math.max(0, ed.findIndex(l => hasText(l) && l.t == null));
  edUnit = 0;
  edSel = null;
  $('#edText').value = edTextOf();
  edHead();
  edRender();
}
$('#edLoad').onclick = edLoad;

// Abrir una letra de la biblioteca (aunque no esté sonando): Biblioteca → "Letras guardadas"
async function edOpenItem(s) {
  if (edDirty && !confirm('Se perderán los cambios sin guardar del editor. ¿Abrir esta letra?')) return;
  const get = url => fetch(url, { cache: 'no-cache' }).then(r => r.text());
  const src = s.words || s.lrc;
  const list = src ? parseLRC(await get(src)) : [];
  if (s.tr) addTranslation(list, parseLRC(await get(s.tr)));
  edDirty = false;
  if (!src && s.txt) edPlain = { name: s.name, text: await get(s.txt) };
  const keep = { lines, lyricsItem };
  lines = list;   // edLoad lee de "lines" y "lyricsItem": se prestan un momento
  lyricsItem = s;
  edLoad();
  ({ lines, lyricsItem } = keep);
  edSeen = edNameNow();   // que al abrir el editor no la cambie por la canción que suena
  edHead();
  showView('editor');
}

// ---------- Texto ----------
const edTextOf = () => ed.map(l => l.text).join('\n');

// Misma línea aunque cambien mayúsculas o puntuación (así "Corregir formato" no borra tiempos)
const same = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Pasa el texto escrito a líneas, conservando los tiempos de las líneas que no cambiaron
function edFromText(txt) {
  if (/^\s*\[\d+:\d+/m.test(txt)) {   // pegaron un .lrc: se toma con sus tiempos
    ed = parseLRC(txt).map(l => ({ t: l.t, text: l.text, tr: '', units: null, kind: 'palabra' }));
    return;
  }
  const rows = txt.split(/\r?\n/).map(r => r.replace(/\s+/g, ' ').trim())
    .filter((r, k, a) => r || (k > 0 && a[k - 1]));   // sin renglones vacíos repetidos
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  const old = ed;
  let p = 0;
  ed = rows.map((text, i) => {
    for (let k = p; k < Math.min(old.length, p + 8); k++) {
      if (same(old[k].text, text)) { p = k + 1; return { ...old[k], text, units: remapUnits(old[k], text) }; }
    }
    // línea corregida (cambió una palabra): conserva su tiempo, salvo que sea una línea nueva insertada
    const o = old[p];
    if (o && !!o.text === !!text && !rows.slice(i + 1, i + 8).some(r => same(r, o.text))) {
      p++;
      return { ...o, text, units: remapUnits(o, text) };
    }
    return { t: null, text, tr: '', units: null, kind: 'palabra' };
  });
}

// Tiempos por palabra/letra de una línea cuyo texto cambió: si tiene las mismas palabras
// (aunque alguna esté corregida), cada una conserva su tiempo
function remapUnits(o, text) {
  if (!o.units || o.text === text) return o.units;
  const ws = text.split(/\s+/);
  // partes viejas agrupadas por palabra
  const groups = [];
  let open = false;
  for (const u of o.units) {
    if (open) groups[groups.length - 1].push(u); else groups.push([u]);
    open = !/\s$/.test(u.w);
  }
  if (groups.length !== ws.length) return null;
  return ws.flatMap((w, k) => {
    const end = k < ws.length - 1 ? ' ' : '';
    const g = groups[k], oldW = g.map(u => u.w).join('').trim();
    if (o.kind !== 'letra') return [{ w: w + end, t: g[0].t }];
    if (oldW === w) return g.map((u, j) => ({ t: u.t, w: u.w.trim() + (j === g.length - 1 ? end : '') }));
    return [...w].map((c, j) => ({ w: c + (j === w.length - 1 ? end : ''), t: j ? null : g[0].t }));
  });
}

// Avisos con las reglas de Musixmatch
const X_MARK = /\s*\(?\s*[x×]\s*(\d+)\s*\)?\s*$/i;
const TAG = /^\[?\s*(coro|chorus|verso|verse|puente|bridge|intro|outro|pre-?coro|pre-?chorus|hook|estribillo)\b.*\]?$/i;
function edWarnings() {
  const out = [];
  $('#edText').value.split(/\r?\n/).forEach((r, k) => {
    const t = r.trim(), n = `Línea ${k + 1}`;
    if (!t) return;
    if (X_MARK.test(t)) out.push([n, `"${t.match(X_MARK)[0].trim()}": escribe la repetición completa`, k]);
    else if (TAG.test(t)) out.push([n, 'las etiquetas (coro, verso…) no van en la letra: usa un renglón vacío', k]);
    if (/^\p{Ll}/u.test(t)) out.push([n, 'empieza en minúscula']);
    if (/[.,;:]$/.test(t) && !/\.\.\.$/.test(t)) out.push([n, 'puntuación al final']);
    if (/\s{2,}/.test(r.trim())) out.push([n, 'espacios dobles']);
  });
  return out;
}

function edRenderWarn() {
  const box = $('#edWarn');
  box.innerHTML = '';
  const w = edWarnings();
  if (!w.length) return;
  const head = Object.assign(document.createElement('div'), { className: 'head', textContent: `${w.length} aviso${w.length > 1 ? 's' : ''} de formato` });
  box.append(head);
  for (const [n, msg, k] of w.slice(0, 8)) {
    const row = Object.assign(document.createElement('div'), { textContent: `${n}: ${msg}` });
    if (k != null && X_MARK.test($('#edText').value.split(/\r?\n/)[k].trim())) {
      const b = Object.assign(document.createElement('button'), { textContent: 'Expandir' });
      b.onclick = () => { $('#edText').value = expandRepeat($('#edText').value, k); edTextInput(); };
      row.append(' ', b);
    }
    box.append(row);
  }
  if (w.length > 8) box.append(Object.assign(document.createElement('div'), { textContent: `…y ${w.length - 8} más` }));
}

// "x2" al final de una línea repite la línea; "(x2)" solo en su renglón repite la estrofa anterior
function expandRepeat(txt, k) {
  const rows = txt.split(/\r?\n/);
  const n = +rows[k].match(X_MARK)[1];
  const bare = rows[k].replace(X_MARK, '').trim();
  if (bare) rows.splice(k, 1, ...Array(n).fill(bare));
  else {
    let a = k - 1;
    while (a >= 0 && !rows[a].trim()) a--;
    const end = a + 1;
    while (a > 0 && rows[a - 1].trim()) a--;
    const stanza = rows.slice(a, end);
    const copies = [];
    for (let c = 1; c < n; c++) copies.push('', ...stanza);
    rows.splice(k, 1, ...copies.slice(1));   // sin renglón vacío extra donde estaba el "x2"
    if (copies.length) rows.splice(k, 0, '');
  }
  return rows.join('\n');
}

// Corrige lo automático: mayúscula inicial, sin puntuación final, espacios y etiquetas
$('#edFix').onclick = () => {
  let txt = $('#edText').value;
  for (let k; (k = txt.split(/\r?\n/).findIndex(r => X_MARK.test(r.trim()))) >= 0;) txt = expandRepeat(txt, k);
  $('#edText').value = txt.split(/\r?\n/)
    .map(r => r.replace(/\s+/g, ' ').trim())
    .filter(r => !TAG.test(r))
    .map(r => r.replace(/(?<!\.)[.,;:]+$/, '').replace(/^\p{Ll}/u, c => c.toUpperCase()))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  edTextInput();
};

function edTextInput() {
  edFromText($('#edText').value);
  edChanged();
  edRenderWarn();
}
$('#edText').oninput = edTextInput;

// Buscar en LRCLIB: con tiempos si los tiene (luego se ajustan), si no solo el texto
$('#findBtn').onclick = async () => {
  const title = $('.js-title').textContent, artist = $('.js-artist').textContent;
  if (!audio.src && source === 'local') return alert('Primero reproduce la canción (Biblioteca o Spotify)');
  if (ed.length && !confirm('Se reemplazará la letra del editor. ¿Seguir?')) return;
  $('#findBtn').textContent = 'Buscando…';
  const d = await lrclib(title, artist, duration());
  $('#findBtn').textContent = 'Buscar en LRCLIB';
  const txt = d?.syncedLyrics || d?.plainLyrics;
  if (!txt) return alert(`No encontré la letra de "${title}". Escríbela o pégala.`);
  edName = edNameNow();
  ed = [];
  edFromText(txt);
  $('#edText').value = edTextOf();
  edChanged();
  edRender();
};

// ---------- Sincronizar ----------
// Partes de una línea: palabras ("hola ") o letras ("h", "o", "l", "a ") con su espacio final.
// Al cambiar de palabra a letra, la primera letra de cada palabra conserva su tiempo (y al revés)
function edUnits(l) {
  if (edMode === 'linea' || !hasText(l)) return null;
  const letters = edMode === 'letra';
  if (l.units && l.kind === edMode) return l.units;
  const ws = l.text.split(/\s+/);
  const fresh = ws.flatMap((w, k) => {
    const end = k < ws.length - 1 ? ' ' : '';
    return letters ? [...w].map((c, j) => ({ w: c + (j === w.length - 1 ? end : ''), t: null })) : [{ w: w + end, t: null }];
  });
  if (l.units) {   // convertir los tiempos que ya había
    const words = l.kind === 'letra' ? groupWords(l.units) : l.units.map(u => ({ t: u.t, w: u.w.trim() }));
    if (letters) {
      let k = 0;
      fresh.forEach((u, j) => { if (j === 0 || /\s$/.test(fresh[j - 1].w)) u.t = words[k++]?.t ?? null; });
    } else if (words.length === fresh.length) fresh.forEach((u, j) => (u.t = words[j].t));
  }
  l.units = fresh;
  l.kind = edMode;
  return fresh;
}

// Líneas con el tiempo fuera de orden: las que sobran para que el resto quede en orden
// (la secuencia creciente más larga queda bien; las demás se marcan)
function outOfOrder() {
  const L = ed.filter(l => hasText(l) && l.t != null);
  const len = L.map(() => 1), prev = L.map(() => -1);
  L.forEach((l, i) => { for (let j = 0; j < i; j++) if (L[j].t <= l.t && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; } });
  const ok = new Set();
  for (let i = len.indexOf(Math.max(0, ...len)); i >= 0; i = prev[i]) ok.add(L[i]);
  return new Set(L.filter(l => !ok.has(l)));
}

// Índices de las líneas con texto (las separaciones de estrofa no se marcan)
const edRows = () => ed.map((l, i) => i).filter(i => hasText(ed[i]));

function edNext() {
  const u = edUnits(ed[edCur]);
  if (u && ++edUnit < u.length) return;
  edUnit = 0;
  const r = edRows().find(i => i > edCur);
  edCur = r ?? ed.length;
}

function edMark() {
  const l = ed[edCur];
  if (!l) return;
  const t = now(), u = edUnits(l);
  if (u) {
    u[edUnit].t = t;
    lineStart(l);
    edSel = { i: edCur, k: edUnit };
  } else {
    l.t = t;
    edSel = { i: edCur, k: -1 };
  }
  edChanged();
  edNext();
  edRenderSync();
}

// Retroceso: vuelve un paso y borra ese tiempo
function edUnmark() {
  if (!ed.length) return;
  const u = edUnits(ed[edCur]);
  if (u && edUnit > 0) edUnit--;
  else {
    const r = edRows().filter(i => i < edCur).pop();
    if (r == null) return;
    edCur = r;
    edUnit = (edUnits(ed[r])?.length || 1) - 1;
  }
  const l = ed[edCur], uu = edUnits(l);
  if (uu) uu[edUnit].t = null;
  else l.t = null;
  edSel = null;
  edChanged();
  edRenderSync();
}

// Mover el tiempo de la línea (k = -1) o de una palabra/letra
function edNudge(i, k, d) {
  const l = ed[i];
  const x = k >= 0 ? edUnits(l)?.[k] : l;
  if (!x || x.t == null) return;
  x.t = Math.max(0, Math.round((x.t + d) * 100) / 100);
  if (k >= 0) lineStart(l);
  edSel = { i, k };
  edChanged();
  edRenderSync();
}

function edGo(i, k = 0) {
  edCur = i;
  edUnit = k;
  edRenderSync();
}

// Reproduce desde un poco antes de la línea
function edPlayFrom(i) {
  const t = ed[i].t ?? ed.slice(0, i).reverse().find(l => l.t != null)?.t ?? 0;
  seek(Math.max(0, t - 1));
  if (!isPlaying()) togglePlay();
}

const mini = (txt, title, fn) => {
  const b = Object.assign(document.createElement('button'), { textContent: txt, title });
  b.onclick = e => { e.stopPropagation(); fn(); };
  return b;
};

// Lista tipo Musixmatch: ✕ · « ‹ tiempo › » · ▶ · texto (con sus palabras o letras)
function edRenderSync() {
  const ol = $('#syncList');
  ol.innerHTML = '';
  ol.className = edMode;
  const step = edMode === 'letra' ? 0.05 : 0.1;
  const bad = outOfOrder();
  ed.forEach((l, i) => {
    const li = document.createElement('li');
    li.dataset.i = i;
    if (!hasText(l)) {   // separación entre estrofas
      li.className = 'gap';
      li.textContent = l.t != null ? `… ${fmt(l.t)}` : '';
      ol.append(li);
      return;
    }
    li.className = i === edCur ? 'cur' : '';
    if (bad.has(l)) {   // algo se marcó en el momento equivocado
      li.classList.add('bad');
      li.title = 'Tiempo fuera de orden respecto a las líneas de al lado';
    }
    const time = document.createElement('span');
    time.className = 'tm';
    const b = Object.assign(document.createElement('b'), { textContent: l.t == null ? '--:--.--' : fmt(l.t), title: 'Clic: marcar ahora' });
    b.onclick = e => { e.stopPropagation(); l.t = now(); edSel = { i, k: -1 }; edChanged(); edRenderSync(); };
    time.append(mini('«', '−1 s', () => edNudge(i, -1, -1)), mini('‹', `−${step} s`, () => edNudge(i, -1, -step)), b,
      mini('›', `+${step} s`, () => edNudge(i, -1, step)), mini('»', '+1 s', () => edNudge(i, -1, 1)));
    const tx = document.createElement('span');
    tx.className = 'tx';
    const u = edUnits(l);
    if (!u) tx.textContent = l.text;
    else u.forEach((x, k) => {
      const s = Object.assign(document.createElement('span'), { textContent: x.w.trim(), className: 'u' });
      s.dataset.k = k;
      if (x.t != null) { s.classList.add('set'); s.title = fmt(x.t); }
      if (i === edCur && k === edUnit) s.classList.add('next');
      if (edSel?.i === i && edSel.k === k) s.classList.add('sel');
      tx.append(s);
      if (/\s$/.test(x.w)) tx.append(' ');
    });
    li.append(mini('✕', 'Borrar tiempos de esta línea', () => { l.t = null; u?.forEach(x => (x.t = null)); edChanged(); edRenderSync(); }),
      time, mini('▶', 'Escuchar desde aquí', () => edPlayFrom(i)), tx);
    li.onclick = () => edGo(i, 0);
    // palabra/letra elegida: su tiempo con flechas finas
    if (edSel?.i === i && edSel.k >= 0 && u?.[edSel.k]) {
      const x = u[edSel.k], k = edSel.k;
      const bar = Object.assign(document.createElement('div'), { className: 'unitbar' });
      bar.append(Object.assign(document.createElement('em'), { textContent: x.w.trim() }),
        mini('‹', `−${step} s (←)`, () => edNudge(i, k, -step)),
        Object.assign(document.createElement('b'), { textContent: x.t == null ? '--:--.--' : fmt(x.t) }),
        mini('›', `+${step} s (→)`, () => edNudge(i, k, step)),
        mini('✕', 'Borrar este tiempo', () => { x.t = null; edChanged(); edRenderSync(); }));
      li.append(bar);
    }
    ol.append(li);
  });
  const all = ed.filter(hasText);
  const n = edMode === 'linea' ? all.filter(l => l.t != null).length : all.reduce((a, l) => a + edUnits(l).filter(x => x.t != null).length, 0);
  const tot = edMode === 'linea' ? all.length : all.reduce((a, l) => a + edUnits(l).length, 0);
  $('#edInfo').textContent = all.length ? `${n} de ${tot} ${{ linea: 'líneas', palabra: 'palabras', letra: 'letras' }[edMode]}` : '';
  $('#edHelp').innerHTML = !all.length ? 'Primero escribe o carga la letra en <b>Texto</b>.'
    : `<b>Espacio</b> marca ${edMode === 'linea' ? 'la línea' : edMode === 'palabra' ? 'la palabra' : 'la letra'} resaltada · <b>Retroceso</b> deshace · <b>↑ ↓</b> cambian de línea · <b>← →</b> ajustan el último tiempo · <b>Enter</b> reproduce o pausa` +
      (edMode !== 'linea' ? ' · Con la canción sonando también puedes <b>arrastrar el dedo o el mouse</b> sobre las palabras para marcarlas.' : '');
  ol.querySelector('.cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// Clic en una palabra/letra: queda elegida y se marca desde ahí.
// Con la canción sonando, arrastrar sobre ellas las va marcando al tiempo en que pasas
let edDrag = null;   // {i, k} última marcada al arrastrar
$('#syncList').addEventListener('pointerdown', e => {
  const s = e.target.closest('.u');
  if (!s) return;
  e.stopPropagation();
  const i = +s.closest('li').dataset.i, k = +s.dataset.k;
  if (isPlaying()) {
    e.preventDefault();
    edDrag = { i: -1, k: -1 };
    edDragOver(i, k);
  } else {
    edSel = { i, k };
    edGo(i, k);
  }
});
function edDragOver(i, k) {
  // solo hacia adelante (no vuelve a marcar las que ya pasaste en este arrastre)
  if (i < edDrag.i || (i === edDrag.i && k <= edDrag.k)) return;
  const l = ed[i], x = edUnits(l)?.[k];
  if (!x) return;
  x.t = now();
  lineStart(l);
  edDrag = { i, k };
  edSel = { i, k };
  edCur = i;
  edUnit = k;
  edChanged();
  const s = $(`#syncList li[data-i="${i}"] .u[data-k="${k}"]`);
  s?.classList.add('set');
}
addEventListener('pointermove', e => {
  if (!edDrag) return;
  const s = document.elementFromPoint(e.clientX, e.clientY)?.closest('#syncList .u');
  if (s) edDragOver(+s.closest('li').dataset.i, +s.dataset.k);
});
addEventListener('pointerup', () => {
  if (!edDrag) return;
  edDrag = null;
  edNext();
  edRenderSync();
});

$('#edMode').onclick = e => {
  const m = e.target.dataset.m;
  if (!m) return;
  edMode = m;
  $$('#edMode button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  edSel = null;
  edUnit = 0;
  // seguir desde lo primero sin marcar
  const first = edRows().find(i => (edUnits(ed[i]) || [ed[i]]).some(x => x.t == null));
  edCur = first ?? edCur;
  if (first != null) edUnit = Math.max(0, (edUnits(ed[first]) || []).findIndex(x => x.t == null));
  edRenderSync();
};
$('#edUp').onclick = () => edGo(edRows().filter(i => i < edCur).pop() ?? edCur);
$('#edDown').onclick = () => edGo(edRows().find(i => i > edCur) ?? edCur);
$('#edBack').onclick = () => seek(Math.max(0, now() - 3));
$('#edFwd').onclick = () => seek(now() + 3);
$('#edSpeed').onchange = e => {
  e.target.blur();   // para que Espacio vuelva a marcar
  if (source !== 'local') { e.target.value = '1'; return alert('La velocidad solo se puede cambiar con audio local, no con Spotify'); }
  audio.playbackRate = +e.target.value;
};

// Mientras suena: se resalta la línea que va y sus palabras ya cantadas
function edLive() {
  if (edPane === 'sync' && $('#editor').classList.contains('active')) {
    const t = now();
    let live = -1;
    ed.forEach((l, i) => { if (hasText(l) && l.t != null && l.t <= t) live = i; });
    for (const li of $('#syncList').children) {
      const on = +li.dataset.i === live;
      li.classList.toggle('live', on);
      if (edMode !== 'linea' && (on || li.classList.contains('was'))) {
        const u = edUnits(ed[li.dataset.i]);
        li.querySelectorAll('.u').forEach(s => s.classList.toggle('lit', on && u[s.dataset.k]?.t != null && u[s.dataset.k].t <= t));
      }
      li.classList.toggle('was', on);
    }
  }
  requestAnimationFrame(edLive);
}
requestAnimationFrame(edLive);

// ---------- Traducción ----------
function edRenderTr() {
  const grid = $('#trGrid');
  grid.innerHTML = '';
  ed.forEach(l => {
    if (!hasText(l)) return grid.append(Object.assign(document.createElement('div'), { className: 'gap' }));
    const row = document.createElement('div');
    row.className = 'row';
    const inp = Object.assign(document.createElement('input'), { type: 'text', value: l.tr || '', placeholder: 'Traducción…' });
    inp.oninput = () => { l.tr = inp.value; edChanged(); edTrInfo(); };
    // Enter pasa a la siguiente línea
    inp.onkeydown = e => { if (e.key === 'Enter') grid.querySelectorAll('input')[[...grid.querySelectorAll('input')].indexOf(inp) + 1]?.focus(); };
    row.append(Object.assign(document.createElement('span'), { textContent: l.text }), inp);
    grid.append(row);
  });
  if (!ed.some(hasText)) grid.textContent = 'Primero escribe o carga la letra en Texto.';
  edTrInfo();
}
function edTrInfo() {
  const all = ed.filter(hasText);
  $('#trInfo').textContent = all.length ? `${all.filter(l => l.tr).length} de ${all.length} traducidas` : '';
}

// Formato para traducir en otro lado: "[00:05.74] texto" por línea (o solo el texto si no hay tiempos).
// Al importarla de vuelta se une a la letra por esos tiempos
function edForTr() {
  const rows = ed.filter(hasText).sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity));
  return rows.map(l => (l.t != null ? `[${fmt(l.t)}] ` : '') + l.text).join('\n');
}
$('#trCopy').onclick = async () => {
  if (!ed.some(hasText)) return alert('Primero carga la letra');
  try {
    await navigator.clipboard.writeText(edForTr());
    $('#trInfo').textContent = 'Copiada ✓ (pégala donde vayas a traducir)';
  } catch { alert('No se pudo copiar: usa Descargar para traducir'); }
};
$('#trDl').onclick = () => {
  if (!ed.some(hasText)) return alert('Primero carga la letra');
  download(edForTr(), `${edName || 'letra'} - para traducir.txt`);
};
$('#trDlDone').onclick = () => {
  const tr = ed.filter(l => hasText(l) && l.tr && l.t != null);
  if (!tr.length) return alert('No hay líneas traducidas con tiempo');
  download(tr.map(l => `[${fmt(l.t)}] ${l.tr}`).join('\n'), `${edName || 'letra'}.${$('#trLang').value}.lrc`);
};

$('#trImportBtn').onclick = () => { $('#trImport').hidden = !$('#trImport').hidden; $('#trPaste').focus(); };

// Importar: con tiempos se une por tiempo; sin tiempos, una línea por verso en orden
$('#trApply').onclick = () => {
  const txt = $('#trPaste').value.trim();
  if (!txt) return;
  const rows = ed.filter(hasText);
  let ok = 0, miss = 0;
  if (/^\s*\[\d+:\d+/m.test(txt)) {
    for (const x of parseLRC(txt).filter(x => x.text)) {
      let best = null;
      for (const l of rows) if (l.t != null && Math.abs(l.t - x.t) < 0.3 && (!best || Math.abs(l.t - x.t) < Math.abs(best.t - x.t))) best = l;
      if (best) { best.tr = x.text; ok++; } else miss++;
    }
  } else {
    const tr = txt.split(/\r?\n/).map(r => r.trim()).filter(Boolean);
    rows.forEach((l, k) => { if (tr[k] != null) { l.tr = tr[k]; ok++; } });
    miss = Math.max(0, tr.length - rows.length);
    if (tr.length !== rows.length) alert(`La traducción tiene ${tr.length} líneas y la letra ${rows.length}: revisa que coincidan`);
  }
  if (miss) alert(`${miss} líneas de la traducción no coinciden en tiempo con ninguna línea`);
  $('#trPaste').value = '';
  $('#trImport').hidden = true;
  edChanged();
  edRenderTr();
};
$('#trClear').onclick = () => {
  if (!confirm('¿Borrar toda la traducción del editor?')) return;
  ed.forEach(l => (l.tr = ''));
  edChanged();
  edRenderTr();
};

// ---------- Secciones ----------
function edShow(p) {
  edPane = p;
  $$('#edNav button').forEach(b => b.classList.toggle('on', b.dataset.ed === p));
  $$('.edPane').forEach(el => (el.hidden = el.id !== 'ed-' + p));
  edRender();
}
$$('#edNav button').forEach(b => (b.onclick = () => edShow(b.dataset.ed)));

function edRender() {
  if (edPane === 'texto') {
    if (document.activeElement !== $('#edText')) $('#edText').value = edTextOf();
    edRenderWarn();
  }
  if (edPane === 'sync') edRenderSync();
  if (edPane === 'tr') edRenderTr();
}

// ---------- Teclado (lo llama app.js en la pestaña Editor) ----------
function editorKey(e) {
  if (edPane !== 'sync') {
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    return;
  }
  const keys = {
    Space: edMark, Backspace: edUnmark, Enter: togglePlay,
    ArrowUp: () => $('#edUp').click(), ArrowDown: () => $('#edDown').click(),
    ArrowLeft: () => edSel && edNudge(edSel.i, edSel.k, -(e.shiftKey ? 1 : edMode === 'letra' ? 0.05 : 0.1)),
    ArrowRight: () => edSel && edNudge(edSel.i, edSel.k, e.shiftKey ? 1 : edMode === 'letra' ? 0.05 : 0.1),
  };
  if (!keys[e.code]) return;
  e.preventDefault();
  keys[e.code]();
}

// ---------- Guardar ----------
$('#edSave').onclick = async () => {
  const name = edName || edNameNow();
  if (!name) return alert('Primero pon una canción para saber con qué nombre guardar');
  if (edPane === 'texto') edFromText($('#edText').value);
  for (const l of ed) if (l.t == null) lineStart(l);   // la línea toma su primera palabra
  const rowsT = ed.filter(hasText);
  const sinT = rowsT.filter(l => l.t == null).length;
  const fuera = outOfOrder().size;
  if (rowsT.some(l => l.t != null) && (sinT || fuera)) {
    const msg = [sinT && `${sinT} línea(s) sin tiempo no se guardarán`, fuera && `${fuera} línea(s) tienen el tiempo fuera de orden (en rojo en Sincronizar)`].filter(Boolean).join('\n');
    if (!confirm(`${msg}\n¿Guardar igual?`)) return edShow('sync');
  }
  const timed = ed.filter(l => l.t != null).sort((a, b) => a.t - b.t);
  const files = [];
  if (!timed.length) {
    if (!ed.some(hasText)) return alert('No hay letra para guardar');
    files.push([name + '.txt', edTextOf()]);   // sin tiempos: se guarda el texto para sincronizar luego
  } else {
    files.push([name + '.lrc', toLRC(timed)]);
    if (timed.some(l => l.units?.some(u => u.t != null))) files.push([name + '.palabras.lrc', toWordLRC(timed)]);
    const tr = timed.filter(l => l.tr);
    if (tr.length) files.push([`${name}.${$('#trLang').value}.lrc`, tr.map(l => `[${fmt(l.t)}] ${l.tr}`).join('\n')]);
  }
  // los que ya existen se reemplazan, avisando una vez
  await libReady;
  const have = new Set();
  const item = library.find(s => s.name.toLowerCase() === name.toLowerCase());
  for (const url of [item?.lrc, item?.words, item?.tr, item?.txt]) if (url) have.add(decodeURIComponent(url.split('/').pop()).toLowerCase());
  const repl = files.filter(([f]) => have.has(f.toLowerCase())).map(([f]) => f);
  if (repl.length && !confirm(`Se reemplazarán:\n${repl.join('\n')}\n¿Guardar?`)) return;
  for (const [f, body] of files) if (!(await saveToLibrary(f, body, true))) return;
  edDirty = false;
  edName = name;
  $('#edState').textContent = 'Guardado ✓';
  // el reproductor la usa de una vez
  await (libReady = loadLibrary());
  if (timed.length) {
    lines = parseLRC(files.find(([f]) => f.endsWith('.palabras.lrc'))?.[1] || files[0][1]);
    for (const l of lines) l.tr = timed.find(x => Math.abs(x.t - l.t) < 0.005)?.tr || '';
    renderLyrics();
  }
  setHint('');
};

// Recargar o cerrar con cambios sin guardar: el navegador pregunta antes
addEventListener('beforeunload', e => { if (edDirty) e.preventDefault(); });
