# Notas y hallazgos

## Letras de LRCLIB (canciones sin .lrc propio)

La app busca en lrclib.net y guarda el resultado en `biblioteca/`:

- `Artista - Canción.lrc`: letra con tiempos (sincronizada).
- `Artista - Canción.txt`: solo el texto, para sincronizarlo después en el Editor.
  Se muestra completa y fija (sin línea resaltada) y queda cargada en el Editor.

Nunca sobrescribe un archivo que ya exista (el servidor responde 409).
Si hay `.lrc` y `.txt` de la misma canción, manda el `.lrc`.

### Hallazgo (13/12/2026, "Cloudsparty - Out Of My Mind")

- LRCLIB puede tener **varias versiones de la misma canción**. La búsqueda exacta
  (título + artista + duración) devolvió una versión **sin tiempos**, mientras otra
  versión de la misma canción **sí** estaba sincronizada.
  Ahora: si la exacta no trae tiempos, se busca otra versión con tiempos antes de
  guardar solo el texto.
- Las canciones que solo tenían `.txt` (sin audio ni `.lrc`) no aparecían en la
  biblioteca de la app, así que Spotify no las encontraba y volvía a buscarlas en
  cada reproducción. Ahora la biblioteca también lee los `.txt`.

### Si una canción sigue sin letra

1. Mira en `biblioteca/` si hay un `.txt`: ábrela en el Editor y sincronízala.
2. Si no hay nada, LRCLIB no la tiene: pega la letra en el Editor y sincronízala.
3. Guarda el `.lrc` en `biblioteca/` (y súbelo a Musixmatch si quieres).

## Musixmatch

No tiene forma pública de descargar letras (ni tus propios aportes) y sus
condiciones no permiten guardarlas. Por eso se usa LRCLIB.

## Televisor (Samsung 2017)

Navegador Tizen 3.0 = Chrome 47: no entiende la app normal (variables CSS,
JavaScript moderno). `index.html` lo detecta y abre `tv.html` / `tv.js`, escritos
en JavaScript antiguo (ES5). El navegador no se puede actualizar.

## Editor (editor.js): Texto, Sincronizar y Traducción

Se guarda como `Artista - Canción.palabras.lrc` en formato LRC mejorado:
`[00:12.00]<00:12.00>palabra <00:12.48>otra` (o letra por letra: `<00:12.00>p<00:12.05>a...`). El `.lrc` normal (el que se sube a
Musixmatch) se guarda aparte. Si existe el `.palabras.lrc`, el reproductor lo usa en vez del `.lrc`.
El botón Guardar del editor escribe .lrc, .palabras.lrc y .xx.lrc (traducción) y avisa antes de
reemplazar los que ya existen. Importar traducción: con tiempos se une por tiempo (±0.3 s);
sin tiempos, una línea por verso en orden.
La velocidad lenta solo funciona con audio local (Spotify no lo permite).

### Hallazgo (13/12/2026): en Safari, Espacio no marcaba
Al hacer clic en un botón, Safari deja el foco en el cuadro de texto, así que Espacio escribía
ahí y no marcaba. Ahora "Cargar letra" quita el foco, Espacio con un botón enfocado no lo
vuelve a pulsar, y recargar con marcas sin guardar pide confirmación.

### Hallazgo (14/12/2026, "Marin Hoxha - Only Love")
- LRCLIB puede tener versiones **con tiempos pero mal armadas** (varios versos pegados en una
  línea, paréntesis partidos). Ahora cada versión con tiempos recibe una nota (`lrcQuality`) y se
  elige la mejor; si ninguna sirve, se guarda solo el texto (.txt) para sincronizarla en el Editor.
- Spotify podía lanzar la misma búsqueda dos veces: la segunda encontraba el .lrc ya guardado
  (409) y guardaba además un .txt de sobra. Ahora la búsqueda de una canción se hace una sola vez.

## Apple Music en modo acompañante (16/12/2026)
- `servidor.py` responde `GET /api/musica` (qué suena y en qué segundo) y `POST /api/musica?cmd=`
  (playpause, next, previous, seek, volume). La lectura está en `musica_app.py`.
- Mac: JavaScript for Automation (`osascript -l JavaScript`), no AppleScript, para que los segundos
  salgan como número y no con coma decimal según el idioma del sistema. Probado con la app Música.
- Con Música en pausa y sin canción elegida, `currentTrack` da error: se muestra "no está reproduciendo".
- Windows: controles de medios de Windows (`winsdk`). Sin probar: falta ver si Apple Music para
  Windows informa la posición al segundo; si no, la letra se puede desfasar.
- La app no da la portada: se busca en `itunes.apple.com/search` (permite CORS). Exige que coincida
  el artista; con solo el título salía la portada de otra canción del mismo nombre.
- La letra se busca igual que con Spotify (se reusa `spLoadTrack`).
