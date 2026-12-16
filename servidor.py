# Servidor local del reproductor. Igual que "python3 -m http.server", pero:
# - soporta Range (Safari lo exige para reproducir audio; Chrome lo usa para saltar)
# - escucha en toda la red local, para abrirlo desde el televisor
# - no guarda en caché (así se ven al instante los .lrc que cambies)
# Uso: python3 servidor.py [puerto]
import json, os, re, socket, sys
import musica_app   # modo acompañante de Apple Music
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PUERTO = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, formato, *args):
        # al abrir la página se anota qué navegador es (útil para el televisor)
        headers = getattr(self, 'headers', None)
        if headers and getattr(self, 'path', '') == '/':
            return super().log_message(formato + '  [%s]', *args, headers.get('User-Agent', '?'))
        super().log_message(formato, *args)

    def end_headers(self):
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def send_head(self):
        rango = re.match(r'bytes=(\d*)-(\d*)$', self.headers.get('Range', ''))
        ruta = self.translate_path(self.path)
        if not rango or not os.path.isfile(ruta):
            return super().send_head()   # petición normal

        tam = os.path.getsize(ruta)
        ini, fin = rango.groups()
        if ini:
            ini, fin = int(ini), min(int(fin or tam - 1), tam - 1)
        else:                              # "bytes=-500" = últimos 500 bytes
            ini, fin = max(tam - int(fin), 0), tam - 1
        if ini > fin:
            self.send_error(416)
            return None

        f = open(ruta, 'rb')
        f.seek(ini)
        self.send_response(206)
        self.send_header('Content-Type', self.guess_type(ruta))
        self.send_header('Content-Range', f'bytes {ini}-{fin}/{tam}')
        self.send_header('Content-Length', str(fin - ini + 1))
        self.end_headers()
        self.restante = fin - ini + 1
        return f

    def copyfile(self, origen, destino):
        restante = getattr(self, 'restante', None)
        if restante is None:
            return super().copyfile(origen, destino)
        while restante > 0:                # envía solo el trozo pedido
            trozo = origen.read(min(64 * 1024, restante))
            if not trozo:
                break
            destino.write(trozo)
            restante -= len(trozo)


    def _json(self, d, codigo=200):
        cuerpo = json.dumps(d).encode()
        self.send_response(codigo)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def do_GET(self):
        # Qué suena en la app de Apple Music de este equipo
        if self.path.split('?')[0] == '/api/musica':
            return self._json(musica_app.estado())
        super().do_GET()

    def do_POST(self):
        # Controla la app de Apple Music: /api/musica?cmd=playpause|next|previous|seek|volume&v=número
        from urllib.parse import urlsplit, parse_qs
        url = urlsplit(self.path)
        if url.path != '/api/musica':
            return self.send_error(404)
        q = parse_qs(url.query)
        try:
            musica_app.orden(q.get('cmd', [''])[0], float(q.get('v', ['0'])[0]))
            self._json({'ok': True})
        except Exception as e:
            self._json({'ok': False, 'error': str(e)}, 400)

    def do_PUT(self):
        # Solo permite guardar letras (.lrc o .txt) dentro de biblioteca/, sin sobrescribir
        from urllib.parse import unquote
        nombre = unquote(self.path.split('?')[0])
        m = re.match(r'^/biblioteca/([^/\\]+\.(lrc|txt))$', nombre, re.I)
        largo = int(self.headers.get('Content-Length', 0))
        if not m or '..' in nombre or largo > 512 * 1024:
            return self.send_error(403)
        ruta = os.path.join('biblioteca', m.group(1))
        if os.path.exists(ruta) and 'reemplazar=1' not in self.path:
            return self.send_error(409, 'Ya existe')
        with open(ruta, 'wb') as f:
            f.write(self.rfile.read(largo))
        self.send_response(201)
        self.send_header('Content-Length', '0')
        self.end_headers()


def ip_local():
    # IP de este equipo en la red de la casa (no envía nada)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(('192.168.0.1', 1))
            return s.getsockname()[0]
        except OSError:
            return None


os.chdir(os.path.dirname(os.path.abspath(__file__)))
print(f'En este equipo:  http://127.0.0.1:{PUERTO}')
if ip_local():
    print(f'En el televisor: http://{ip_local()}:{PUERTO}  (misma red wifi)')
print('Ctrl+C para detener')
try:
    ThreadingHTTPServer(('0.0.0.0', PUERTO), Handler).serve_forever()
except KeyboardInterrupt:
    pass
