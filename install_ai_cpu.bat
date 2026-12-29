@echo off
chcp 65001 >nul
title DAVID 1.0 - CPU KI-Erweiterung installieren
cd /d "%~dp0"
set PIP_USER_FLAG=
if "%VIRTUAL_ENV%"=="" set PIP_USER_FLAG=--user
echo ============================================================
echo  DAVID 1.0 - Optionale CPU-KI installieren (ohne NVIDIA GPU)
echo  Pakete: PyTorch (CPU), OpenCV, Ultralytics YOLO, RapidOCR
echo ============================================================
echo.
python -m pip install %PIP_USER_FLAG% --upgrade pip
if errorlevel 1 goto :error

echo.
echo [1/2] Installiere PyTorch (CPU-Version)...
python -m pip install %PIP_USER_FLAG% torch torchvision --index-url https://download.pytorch.org/whl/cpu
if errorlevel 1 goto :error

echo.
echo [2/2] Installiere YOLO, OpenCV und RapidOCR (ONNX CPU)...
python -m pip install %PIP_USER_FLAG% -r "%~dp0requirements-ai.txt"
if errorlevel 1 goto :error

echo.
echo ============================================================
echo  Fertig! Starte DAVID 1.0 neu, um die KI-Stufe B zu nutzen.
echo ============================================================
pause
exit /b 0

:error
echo.
echo Fehler bei der Installation. Bitte pruefe deine Internetverbindung.
pause
exit /b 1
