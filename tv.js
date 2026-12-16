// Versión TV: JavaScript antiguo (ES5) para el navegador de Samsung 2017 (Chrome 47).
// Sin let/const, sin funciones flecha, sin async/await, sin fetch: solo var, function y XHR.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var audio = $('audio');
  var songs = [];       // [{name, audio, lrc, tr, cover}]
  var song = null;      // canción actual
  var lines = [];       // [{t, text, tr}]
  var current = -1;
  // Letra: 'orig' (original), 'tr' (traducida) o 'ambas'
  var trMode = localStorage.getItem('tvTrMode') || 'ambas';
  var TR_NAMES = { orig: 'Letra: original', tr: 'Letra: traducida', ambas: 'Letra: ambas' };

  // ---------- Utilidades ----------
  function get(url, ok, fail) {
    var x = new XMLHttpRequest();
    x.open('GET', url);
    x.onload = function () { if (x.status < 400) ok(x.responseText); else if (fail) fail(); };
    x.onerror = function () { if (fail) fail(); };
    x.send();
  }

  function parseLRC(text) {
    var out = [];
    text.split(/\r?\n/).forEach(function (row) {
      var txt = row.replace(/\[[^\]]*\]/g, '').trim();
      var re = /\[(\d+):(\d+(?:\.\d+)?)\]/g, m;
      while ((m = re.exec(row))) out.push({ t: +m[1] * 60 + +m[2], text: txt, tr: '' });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }

  function clock(t) {
    t = Math.max(0, Math.floor(t || 0));
    var s = t % 60;
    return Math.floor(t / 60) + ':' + (s < 10 ? '0' : '') + s;
  }

  function fileName(href) {
    var f = decodeURIComponent(href.split('?')[0].split('/').pop());
    return f.normalize ? f.normalize('NFC') : f;
  }

  // ---------- Biblioteca ----------
  function loadLibrary() {
    get('biblioteca/', function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var links = doc.querySelectorAll('a[href]');
      var byName = {};
      for (var i = 0; i < links.length; i++) {
        var href = 'biblioteca/' + links[i].getAttribute('href');
        var file = fileName(href);
        var isTr = /\.[a-z]{2}\.lrc$/i.test(file);
        var name = file.replace(/\.[a-z]{2}\.lrc$/i, '').replace(/\.[^.]+$/, '');
        var key = name.toLowerCase();
        var item = byName[key] || (byName[key] = { name: name });
        if (/\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i.test(file)) { item.audio = href; item.name = name; }
        else if (isTr) item.tr = href;
        else if (/\.lrc$/i.test(file)) item.lrc = href;
        else if (/\.(jpe?g|png|webp)$/i.test(file)) item.cover = href;
      }
      songs = [];
      for (var k in byName) if (byName[k].audio) songs.push(byName[k]);
      songs.sort(function (a, b) { return a.name.localeCompare(b.name); });
      renderList();
    }, function () { $('list').textContent = 'No se pudo leer la carpeta biblioteca.'; });
  }

  function renderList() {
    var box = $('list');
    box.innerHTML = '';
    if (!songs.length) { box.textContent = 'La carpeta biblioteca está vacía.'; return; }
    songs.forEach(function (s, i) {
      var b = document.createElement('button');
      var th = document.createElement('span');
      th.className = 'thumb';
      if (s.cover) th.style.backgroundImage = 'url("' + s.cover + '")';
      else th.textContent = '♪';
      var nm = document.createElement('span');
      nm.className = 'name';
      nm.textContent = s.name;
      b.appendChild(th);
      b.appendChild(nm);
      if (!s.lrc) {
        var bd = document.createElement('span');
        bd.className = 'badge';
        bd.textContent = 'sin letra';
        b.appendChild(bd);
      }
      b.onclick = function () { play(i); };
      box.appendChild(b);
    });
    var first = box.querySelector('button');
    if (first) first.focus();
  }

  // ---------- Reproducción ----------
  function play(i) {
    song = songs[(i + songs.length) % songs.length];
    var parts = song.name.split(' - ');
    $('title').textContent = parts.length > 1 ? parts.slice(1).join(' - ') : song.name;
    $('artist').textContent = parts.length > 1 ? parts[0] : '';
    var img = song.cover ? 'url("' + song.cover + '")' : 'none';
    $('cover').style.backgroundImage = img;
    $('cover').textContent = song.cover ? '' : '♪';
    $('bg').style.backgroundImage = img;
    setColor(song.cover);
    lines = [];
    renderLyrics();
    audio.src = song.audio;
    audio.play();
    $('listView').className = 'hidden';
    $('playerView').className = '';
    $('playBtn').focus();
    if (song.lrc) {
      get(song.lrc, function (txt) {
        lines = parseLRC(txt);
        if (song.tr) {
          get(song.tr, function (t2) {
            var tr = parseLRC(t2);
            lines.forEach(function (l) {
              for (var j = 0; j < tr.length; j++) if (Math.abs(tr[j].t - l.t) < 0.05) { l.tr = tr[j].text; break; }
            });
            renderLyrics();
          });
        }
        renderLyrics();
      });
    }
  }

  function backToList() {
    audio.pause();
    $('playerView').className = 'hidden';
    $('listView').className = '';
    var btns = $('list').querySelectorAll('button');
    var i = songs.indexOf(song);
    if (btns[i]) btns[i].focus();
  }

  function togglePlay() { if (audio.paused) audio.play(); else audio.pause(); }
  function skip(sec) { audio.currentTime = Math.max(0, Math.min((audio.duration || 0) - 0.5, audio.currentTime + sec)); }
  function step(dir) {
    if (dir < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
    play(songs.indexOf(song) + dir);
  }

  // Color predominante de la portada (versión simple: promedio con más peso a lo saturado)
  function setColor(src) {
    var view = $('playerView');
    view.style.backgroundColor = '#3a2f4a';
    if (!src) return;
    var img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas');
      c.width = c.height = 24;
      var ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, 24, 24);
      var d = ctx.getImageData(0, 0, 24, 24).data, r = 0, g = 0, b = 0, w = 0;
      for (var i = 0; i < d.length; i += 4) {
        var mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        var peso = 1 + (mx - mn) / 32;
        r += d[i] * peso; g += d[i + 1] * peso; b += d[i + 2] * peso; w += peso;
      }
      // oscurecer para que el texto blanco se lea
      var k = 0.55;
      view.style.backgroundColor = 'rgb(' + Math.round(r / w * k) + ',' + Math.round(g / w * k) + ',' + Math.round(b / w * k) + ')';
    };
    img.src = src;
  }

  // ---------- Letra ----------
  function renderLyrics() {
    var box = $('lyrics');
    box.innerHTML = '';
    current = -1;
    lines.forEach(function (l) {
      var p = document.createElement('p');
      p.textContent = (trMode === 'tr' && l.tr) || l.text || '♪';
      if (l.tr && trMode === 'ambas') {
        var sm = document.createElement('small');
        sm.textContent = l.tr;
        p.appendChild(sm);
      }
      p.onclick = function () { audio.currentTime = l.t; };
      box.appendChild(p);
    });
    box.style.webkitTransform = box.style.transform = 'translateY(40vh)';
    var hint = $('hint');
    if (song && !lines.length) {
      hint.textContent = song.lrc ? 'Cargando letra…' : 'Esta canción no tiene letra sincronizada';
      hint.className = '';
    } else hint.className = 'hidden';
  }

  function tick() {
    var t = audio.currentTime || 0, d = audio.duration || 0;
    $('fill').style.width = (d ? t / d * 100 : 0) + '%';
    $('tCur').textContent = clock(t);
    $('tLeft').textContent = '-' + clock(d - t);
    $('playBtn').textContent = audio.paused ? '▶' : '❚❚';

    var i = -1;
    while (i + 1 < lines.length && lines[i + 1].t <= t + 0.15) i++;
    if (i !== current) {
      var ps = $('lyrics').children;
      if (ps[current]) ps[current].className = '';
      if (ps[i]) {
        ps[i].className = 'now';
        // sube la letra para dejar la línea actual a un tercio de la pantalla
        var y = window.innerHeight * 0.33 - ps[i].offsetTop - ps[i].offsetHeight / 2;
        $('lyrics').style.webkitTransform = $('lyrics').style.transform = 'translateY(' + y + 'px)';
      }
      current = i;
    }
  }
  setInterval(tick, 200);

  // ---------- Botones y control remoto ----------
  $('playBtn').onclick = togglePlay;
  $('prevBtn').onclick = function () { step(-1); };
  $('nextBtn').onclick = function () { step(1); };
  $('backBtn').onclick = backToList;
  $('trBtn').onclick = function () {
    trMode = { orig: 'tr', tr: 'ambas', ambas: 'orig' }[trMode];
    localStorage.setItem('tvTrMode', trMode);
    applyTr();
    renderLyrics();
  };
  $('track').onclick = function (e) {
    var r = this.getBoundingClientRect();
    if (audio.duration) audio.currentTime = (e.clientX - r.left) / r.width * audio.duration;
  };
  audio.onended = function () { step(1); };

  // Pantalla completa: oculta la barra del navegador del televisor
  function toggleFull() {
    var d = document, el = d.documentElement;
    var on = d.fullscreenElement || d.webkitFullscreenElement;
    if (on) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
  }
  var fsBtns = document.querySelectorAll('.fsBtn');
  for (var f = 0; f < fsBtns.length; f++) fsBtns[f].onclick = toggleFull;

  function applyTr() {
    $('trBtn').textContent = TR_NAMES[trMode];
  }
  applyTr();

  // Mover el foco entre botones con las flechas (por si el navegador no lo hace solo)
  function moveFocus(dir) {
    var view = $('playerView').className === 'hidden' ? $('listView') : $('playerView');
    var btns = Array.prototype.slice.call(view.querySelectorAll('button'));
    var i = btns.indexOf(document.activeElement);
    var next = btns[Math.max(0, Math.min(btns.length - 1, i + dir))];
    if (next) { next.focus(); if (next.scrollIntoViewIfNeeded) next.scrollIntoViewIfNeeded(); }
  }

  // Teclas del control Samsung: 415 play, 19 pausa, 10252 play/pausa, 417 adelantar, 412 retroceder,
  // 413 stop, 10009 volver. Algunas solo llegan si el navegador las deja pasar.
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode, playing = $('playerView').className !== 'hidden';
    // Esc (o Volver del control) primero sale de pantalla completa
    if ((k === 27 || k === 10009) && (document.fullscreenElement || document.webkitFullscreenElement)) {
      toggleFull();
      e.preventDefault();
      return;
    }
    if (k === 38 || k === 37) { moveFocus(-1); e.preventDefault(); }
    else if (k === 40 || k === 39) { moveFocus(1); e.preventDefault(); }
    else if (!playing) return;
    else if (k === 415 || k === 19 || k === 10252 || k === 32) { togglePlay(); e.preventDefault(); }
    else if (k === 417) skip(10);
    else if (k === 412) skip(-10);
    else if (k === 413 || k === 10009 || k === 8) { backToList(); e.preventDefault(); }
  });

  loadLibrary();
})();
