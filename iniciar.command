#!/bin/bash
# Doble clic para servir el reproductor en http://127.0.0.1:8080 (Spotify no acepta "localhost").
# En la ventana aparece también la dirección para abrirlo desde el televisor.
cd "$(dirname "$0")"
(sleep 1; open "http://127.0.0.1:8080") &
python3 servidor.py 8080
