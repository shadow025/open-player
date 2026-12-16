# Open Player — reproductor con letras sincronizadas

Reproductor de música personal para Mac y televisor, con letras que avanzan al ritmo de la
canción (línea por línea, palabra por palabra o letra por letra) y un editor para sincronizarlas.

- HTML, CSS y JavaScript puro: sin frameworks, sin `npm install` y sin pasos de compilación.
- Un servidor pequeño en Python (`servidor.py`) sirve la página y guarda las letras que edites.
- Formato de letras: `.lrc` estándar (`[mm:ss.xx]texto`), compatible con Musixmatch.

## Requisitos

- **Python 3** (en Mac viene instalado; compruébalo con `python3 --version`).
- Un navegador moderno: Safari, Chrome o Firefox.
- Opcional: cuenta de Spotify (modo acompañante) o de Apple Developer (Apple Music).

## Montarlo en 3 pasos

1. **Descarga el proyecto**

   ```bash
   git clone https://github.com/shadow025/open-player.git
   ```

2. **Arranca el servidor** dentro de la carpeta

   ```bash
   cd open-player
   python3 servidor.py 8080
   ```

   En Mac también puedes hacer doble clic en `iniciar.command`. La primera vez quizá tengas que
   darle permiso: clic derecho → Abrir, o ejecutar `chmod +x iniciar.command`.

3. **Abre** http://127.0.0.1:8080

   Usa `127.0.0.1` y no `localhost`, porque Spotify no acepta `localhost`.

Para detener el servidor, pulsa `Ctrl+C` en la terminal donde corre.

### Dejarlo corriendo en segundo plano (Mac)

```bash
nohup python3 servidor.py 8080 >> ~/Library/Logs/reproductor-letras.log 2>&1 &
```

Para detenerlo:

```bash
pkill -f "servidor.py 8080"
```

## Tu música: la carpeta `biblioteca/`

Copia ahí tus canciones. Los archivos de una misma canción se emparejan por nombre, con el formato
`Artista - Canción`.

| Archivo | Para qué sirve |
|---|---|
| `Artista - Canción.mp3` (o `.m4a`, `.aac`, `.wav`, `.ogg`, `.opus`, `.flac`) | El audio |
| `Artista - Canción.jpg` (o `.png`, `.webp`) | La portada (opcional) |
| `Artista - Canción.lrc` | Letra con tiempos por línea |
| `Artista - Canción.palabras.lrc` | Tiempos por palabra o por letra (la crea el Editor) |
| `Artista - Canción.es.lrc` | Traducción (cualquier código de idioma de 2 letras) |
| `Artista - Canción.txt` | Letra sin tiempos, para sincronizarla después |

Si una canción no tiene letra, la app la busca en [LRCLIB](https://lrclib.net) (gratis, sin
cuenta) y la guarda en `biblioteca/`.

Las letras no se suben al repositorio (ver `.gitignore`) porque tienen derechos de autor.

## Editor de letras

En la pestaña **Editor** hay tres partes:

- **Texto:** pega o corrige la letra. Avisa de errores de formato.
- **Sincronizar:** marca tiempos con la barra espaciadora mientras suena la canción, por línea,
  palabra o letra. También puedes arrastrar el dedo o el ratón sobre las palabras.
  - `Espacio`: marcar
  - `Retroceso`: desmarcar
  - `↑` `↓`: cambiar de línea
  - `←` `→`: mover el tiempo (con `Shift`, de un segundo en un segundo)
  - `Enter`: reproducir o pausar
- **Traducción:** escribe o importa la traducción línea por línea, y descarga el formato para
  traducir.

**Guardar** escribe los archivos en `biblioteca/`. Antes de reemplazar uno que ya existe, pregunta.

## Verlo en el televisor

Con el servidor corriendo, abre en el navegador del televisor `http://IP-DEL-MAC:8080`.

Para saber la IP del Mac:

```bash
ipconfig getifaddr en0
```

El Mac y el televisor deben estar en la misma red Wi-Fi. Los televisores con navegadores viejos
(por ejemplo Samsung Tizen 2017) abren automáticamente la versión simple `tv.html`.

## Spotify (opcional)

El modo acompañante muestra la letra de lo que suena en Spotify, en cualquier dispositivo.

1. Crea una app en https://developer.spotify.com/dashboard.
2. En **Redirect URIs** agrega exactamente `http://127.0.0.1:8080/`.
3. Copia el **Client ID** y pégalo en la pestaña Spotify del reproductor.
   - El Client ID no es secreto.
   - El Client Secret no hace falta y nunca se debe compartir.

## Apple Music (opcional)

### Modo acompañante (recomendado, gratis)

Igual que con Spotify: pones la música en la app **Apple Music** y el reproductor muestra la letra
sincronizada. Funciona con la app del mismo equipo donde corre `servidor.py`. La página la puedes
abrir desde otro aparato de la misma red (iPad, celular, televisor) con `http://IP-DEL-EQUIPO:8080`.

1. Arranca `servidor.py` en el equipo que tiene Apple Music.
2. En la pestaña Apple Music, pulsa **Seguir lo que suena en Apple Music**.

Desde la barra puedes pausar, saltar, cambiar de canción y, en Mac, el volumen.

- **Mac:** usa la app Música. La primera vez, macOS pregunta si Python (o Terminal) puede
  controlar Música: acepta. Si lo negaste, actívalo en Ajustes del Sistema → Privacidad y
  seguridad → Automatización.
- **Windows (sin probar todavía):** usa la app Apple Music o iTunes. Instala antes
  `pip install winsdk`. El volumen no se puede cambiar desde la página.

### MusicKit (suena en el navegador, sin probar con una cuenta real)

Necesitas una cuenta de Apple Developer (de pago), una llave de MusicKit (`.p8`) y una
suscripción a Apple Music.

1. Instala la dependencia:

   ```bash
   npm install jsonwebtoken
   ```

2. Genera el token:

   ```bash
   node generar-token.mjs TEAM_ID KEY_ID AuthKey_XXXX.p8
   ```

3. Pega el token en la pestaña Apple Music, dentro de "Otra forma: MusicKit".

No subas nunca el archivo `.p8` al repositorio.

## Archivos del proyecto

| Archivo | Qué hace |
|---|---|
| `index.html` | La página |
| `styles.css` | Los estilos |
| `app.js` | Reproductor, biblioteca, lectura de `.lrc`, búsqueda en LRCLIB |
| `editor.js` | Editor: texto, sincronización y traducción |
| `spotify.js` | Modo acompañante de Spotify |
| `apple.js` | Apple Music: modo acompañante y MusicKit |
| `musica_app.py` | Lee y controla la app Apple Music (Mac y Windows) para el modo acompañante |
| `tv.html`, `tv.js` | Versión para televisores antiguos (ES5) |
| `servidor.py` | Sirve la página, permite saltar dentro del audio en Safari y guarda las letras (PUT) |
| `iniciar.command` | Doble clic en Mac para arrancar |
| `NOTAS.md` | Hallazgos y decisiones |

## Problemas comunes

- **No se ven los cambios:** recarga sin caché con `Cmd+Shift+R`.
- **"Address already in use":** el servidor ya está corriendo. Abre la página directamente o
  usa otro puerto: `python3 servidor.py 8081`.
- **El televisor no abre la página:** revisa que estés en la misma red y que el firewall del Mac
  deje pasar a Python.
- **Spotify da error al conectar:** el Redirect URI de tu app de Spotify debe coincidir
  exactamente con la dirección que usas, incluida la `/` final.
