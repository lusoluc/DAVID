#!/usr/bin/env bash
# ==============================================================================
# Build dist/DAVID-1.0-macOS.dmg (run on macOS, e.g. GitHub Actions macos-latest)
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

mkdir -p "${DIST_DIR}"

# Build a clickable installer .app wrapper inside the DMG
APP_WRAP="${STAGE_DIR}/Install DAVID 1.0.app"
mkdir -p "${APP_WRAP}/Contents/MacOS" "${APP_WRAP}/Contents/Resources"

cat > "${APP_WRAP}/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Install DAVID 1.0</string>
  <key>CFBundleDisplayName</key>
  <string>Install DAVID 1.0</string>
  <key>CFBundleIdentifier</key>
  <string>de.carloslucas.david.installer</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleExecutable</key>
  <string>install</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
</dict>
</plist>
PLIST

cp "${ROOT_DIR}/installer/macos/Install-DAVID-Mac.command" "${APP_WRAP}/Contents/Resources/Install-DAVID-Mac.command"
chmod +x "${APP_WRAP}/Contents/Resources/Install-DAVID-Mac.command"

# Bundle clean app.zip snapshot so the DMG can also install fast/offline
python3 - "${ROOT_DIR}" "${APP_WRAP}/Contents/Resources/payload/app.zip" <<'PYEOF'
import sys, zipfile
from pathlib import Path

root = Path(sys.argv[1])
dest = Path(sys.argv[2])
dest.parent.mkdir(parents=True, exist_ok=True)
exclude_top = {"data", ".git", "dist", "website", "pwa-static", "__pycache__", ".venv", "venv"}

with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(root)
        if rel.parts[0] in exclude_top or "__pycache__" in rel.parts:
            continue
        if p.suffix.lower() in {".pyc", ".db", ".log", ".tmp", ".mp4", ".mov", ".pt", ".onnx"}:
            continue
        zf.write(p, arcname=f"DAVID-1.0/{rel.as_posix()}")
PYEOF

# Optional .icns icon generation using macOS built-in sips/iconutil
ICON_SRC="${ROOT_DIR}/frontend/icons/icon-512.png"
if [ -f "${ICON_SRC}" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET="${STAGE_DIR}/AppIcon.iconset"
  mkdir -p "${ICONSET}"
  for sz in 16 32 128 256 512; do
    sips -z "${sz}" "${sz}" "${ICON_SRC}" --out "${ICONSET}/icon_${sz}x${sz}.png" >/dev/null
  done
  cp "${ICONSET}/icon_32x32.png" "${ICONSET}/icon_16x16@2x.png"
  cp "${ICONSET}/icon_256x256.png" "${ICONSET}/icon_128x128@2x.png"
  cp "${ICONSET}/icon_512x512.png" "${ICONSET}/icon_256x256@2x.png"
  iconutil -c icns "${ICONSET}" -o "${APP_WRAP}/Contents/Resources/AppIcon.icns" || true
fi

cat > "${APP_WRAP}/Contents/MacOS/install" <<'EXEC'
#!/usr/bin/env bash
RES_DIR="$(cd "$(dirname "$0")/../Resources" && pwd)"
osascript -e "tell application \"Terminal\" to do script \"bash '${RES_DIR}/Install-DAVID-Mac.command'\"" -e "tell application \"Terminal\" to activate"
EXEC
chmod +x "${APP_WRAP}/Contents/MacOS/install"

cat > "${STAGE_DIR}/LIESMICH - README.txt" <<'README'
DAVID 1.0 — macOS Installation
==============================
DE: Doppelklick auf "Install DAVID 1.0" (beim ersten Mal ggf. Rechtsklick -> Oeffnen).
EN: Double-click "Install DAVID 1.0" (first run: Right-click -> Open if macOS asks).
PT: Duplo clique em "Install DAVID 1.0" (1.ª vez: botão direito -> Abrir).
README

DMG_OUT="${DIST_DIR}/DAVID-1.0-macOS.dmg"
rm -f "${DMG_OUT}"
hdiutil create -volname "DAVID 1.0" -srcfolder "${STAGE_DIR}" -ov -format UDZO "${DMG_OUT}"
echo "Built ${DMG_OUT}"
