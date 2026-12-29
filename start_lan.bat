@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ================================================================
echo   DAVID 1.0 - Kabinen- / Tablet-Modus (WLAN / LAN)
echo ================================================================
echo.
echo Startet DAVID 1.0 fuer iPad, iPhone & Android im lokalen Netzwerk.
echo.
echo Tipps fuer die Halle / Kabine:
echo   1. Laptop und Tablet ins gleiche WLAN oder Windows-Hotspot verbinden.
echo   2. Falls die Windows-Firewall fragt: "Privates Netzwerk" zulassen.
echo   3. Am PC oeffnet sich DAVID automatisch. Danach einfach QR-Code scannen!
echo   4. In der Halle ohne WLAN? Windows-Taste -> "Mobiler Hotspot" aktivieren.
echo.
python app.py --lan --open
echo.
pause
