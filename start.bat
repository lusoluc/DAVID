@echo off
chcp 65001 >nul
title DAVID 1.0 - Handball Video-Analyse
cd /d "%~dp0"
echo Starte DAVID 1.0 ...
python app.py --open
if errorlevel 1 (
    echo.
    echo Fehler beim Starten von DAVID 1.0.
    echo Bitte pruefe, ob Python 3.10+ installiert ist, alte DAVID-Fenster geschlossen wurden
    echo oder fuehre aus:
    echo   pip install -r requirements.txt
    pause
)
