# Lee y controla la app de Apple Music del equipo donde corre servidor.py (modo acompañante).
# - Mac: app Música, por JavaScript for Automation (osascript). La primera vez macOS pide permiso.
# - Windows: app Apple Music o iTunes, por los controles de medios de Windows.
#   Necesita: pip install winsdk   (sin probar todavía en un Windows real)
import json, subprocess, sys, time

# ---------- Mac ----------
LEER_MAC = r'''
const m = Application('Music');
if (!m.running()) JSON.stringify({ ok: false, error: 'La app Música no está abierta' });
else {
  const st = m.playerState();
  let t = null;
  try { t = m.currentTrack(); t.name(); } catch (e) { t = null; }
  if (st === 'stopped' || !t) JSON.stringify({ ok: false, error: 'Música no está reproduciendo nada' });
  else {
    let id = '';
    try { id = t.persistentID(); } catch (e) {}
    JSON.stringify({ ok: true, playing: st === 'playing', pos: m.playerPosition(), dur: t.duration(),
      title: t.name(), artist: t.artist(), album: t.album(), id: id || t.artist() + ' - ' + t.name(),
      volume: m.soundVolume() / 100 });
  }
}
'''

ORDENES_MAC = {
    'playpause': "m.playpause()",
    'next': "m.nextTrack()",
    'previous': "m.previousTrack()",
    'seek': "m.playerPosition = {v}",
    'volume': "m.soundVolume = Math.round({v} * 100)",
}


def _jxa(codigo):
    r = subprocess.run(['osascript', '-l', 'JavaScript', '-e', codigo],
                       capture_output=True, text=True, timeout=5)
    if r.returncode != 0:
        err = r.stderr.strip()
        if '-1743' in err:   # macOS negó el permiso de automatización
            err = 'Falta permiso: Ajustes del Sistema → Privacidad y seguridad → Automatización'
        raise RuntimeError(err)
    return r.stdout.strip()


# ---------- Windows ----------
def _ventanas():
    import asyncio
    try:
        from winsdk.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as M
    except ImportError:
        try:
            from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as M
        except ImportError:
            raise RuntimeError('Falta instalar: pip install winsdk')
    return asyncio, M


async def _sesion(M):
    mgr = await M.request_async()
    for s in mgr.get_sessions():   # prefiere Apple Music o iTunes aunque haya otra app sonando
        app = (s.source_app_user_model_id or '').lower()
        if 'applemusic' in app or 'itunes' in app:
            return s
    return None


async def _leer_win(M):
    s = await _sesion(M)
    if not s:
        return {'ok': False, 'error': 'Apple Music (o iTunes) no está abierto'}
    p = await s.try_get_media_properties_async()
    tl = s.get_timeline_properties()
    playing = s.get_playback_info().playback_status == 4   # 4 = reproduciendo
    pos = tl.position.total_seconds()
    # Windows da la posición de la última actualización: se suma el tiempo pasado desde entonces
    try:
        if playing:
            import datetime
            pasado = datetime.datetime.now(datetime.timezone.utc) - tl.last_updated_time
            pos += max(0, pasado.total_seconds())
    except Exception:
        pass
    return {'ok': True, 'playing': playing, 'pos': pos, 'dur': tl.end_time.total_seconds(),
            'title': p.title, 'artist': p.artist, 'album': p.album_title,
            'id': f'{p.artist} - {p.title}', 'volume': None}


async def _orden_win(M, cmd, v):
    s = await _sesion(M)
    if not s:
        raise RuntimeError('Apple Music (o iTunes) no está abierto')
    if cmd == 'playpause': await s.try_toggle_play_pause_async()
    elif cmd == 'next': await s.try_skip_next_async()
    elif cmd == 'previous': await s.try_skip_previous_async()
    elif cmd == 'seek': await s.try_change_playback_position_async(int(v * 10_000_000))  # en 100 ns
    # el volumen de la app no se puede cambiar desde aquí en Windows


# ---------- Lo que usa servidor.py ----------
def estado():
    try:
        if sys.platform == 'darwin':
            d = json.loads(_jxa(LEER_MAC))
        elif sys.platform == 'win32':
            asyncio, M = _ventanas()
            d = asyncio.run(_leer_win(M))
        else:
            d = {'ok': False, 'error': 'Solo funciona en Mac o Windows'}
    except Exception as e:
        d = {'ok': False, 'error': str(e)}
    d['at'] = time.time()   # momento de la lectura
    return d


def orden(cmd, v=0.0):
    if cmd not in ORDENES_MAC:
        raise ValueError('Orden desconocida')
    if sys.platform == 'darwin':
        _jxa("const m = Application('Music'); " + ORDENES_MAC[cmd].format(v=float(v)))
    elif sys.platform == 'win32':
        asyncio, M = _ventanas()
        asyncio.run(_orden_win(M, cmd, float(v)))
    else:
        raise RuntimeError('Solo funciona en Mac o Windows')
