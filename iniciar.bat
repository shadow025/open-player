@echo off
rem Doble clic para servir el reproductor en http://127.0.0.1:8080 (Spotify no acepta "localhost").
rem Equivalente en Windows de iniciar.command. Si el servidor ya esta corriendo, solo abre el navegador.
cd /d "%~dp0"
set PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe
if not exist "%PY%" set PY=python

netstat -ano | findstr /R /C:":8080 .*LISTENING" >nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:8080"
  exit /b
)

start "" cmd /c "timeout /t 1 >nul & start http://127.0.0.1:8080"
"%PY%" servidor.py 8080
pause
