#!/usr/bin/env bash
# ==============================================================================
# DAVID 1.0 — 1-Click Installer for macOS (Apple Silicon & Intel)
# Installs cleanly into ~/Library/Application Support/DAVID (no sudo required
# when Python 3.10+ and FFmpeg are present) and creates ~/Applications/DAVID 1.0.app
# ==============================================================================
set -euo pipefail

APP_ZIP_URL="https://github.com/lusoluc/DAVID/archive/refs/heads/main.zip"
INSTALL_ROOT="${HOME}/Library/Application Support/DAVID"
APP_DIR="${INSTALL_ROOT}/app"
DATA_DIR="${INSTALL_ROOT}/data"
VENV_DIR="${INSTALL_ROOT}/.venv"
APP_BUNDLE="${HOME}/Applications/DAVID 1.0.app"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Detect language (de / en / pt-PT / pt-BR)
LANG_RAW="$(defaults read -g AppleLocale 2>/dev/null || echo "${LANG:-en}")"
LANG_CODE="de"
case "${LANG_RAW}" in
  pt_BR*|pt-BR*) LANG_CODE="pt-BR" ;;
  pt*)           LANG_CODE="pt-PT" ;;
  en*)           LANG_CODE="en" ;;
  de*)           LANG_CODE="de" ;;
esac

msg() {
  local key="$1"
  case "${LANG_CODE}:${key}" in
    en:title)      echo "=== DAVID 1.0 — macOS 1-Click Setup ===" ;;
    en:step_py)    echo "[1/4] Checking Python 3.10+..." ;;
    en:no_py)      echo "Python 3.10+ not found. Please install it from https://www.python.org/downloads/macos/ (or run: brew install python)." ;;
    en:step_ff)    echo "[2/4] Checking FFmpeg video engine..." ;;
    en:no_ff)      echo "FFmpeg not found. Install it easily via Homebrew: brew install ffmpeg" ;;
    en:step_app)   echo "[3/4] Downloading & configuring DAVID 1.0..." ;;
    en:step_venv)  echo "      Installing required Python packages..." ;;
    en:step_icon)  echo "[4/4] Creating ~/Applications/DAVID 1.0.app..." ;;
    en:done)       echo "Done! DAVID 1.0 is installed in Applications and starting now." ;;

    pt-PT:title)     echo "=== DAVID 1.0 — Instalação 1-Clique macOS ===" ;;
    pt-PT:step_py)   echo "[1/4] A verificar Python 3.10+..." ;;
    pt-PT:no_py)     echo "Python 3.10+ não encontrado. Instale em https://www.python.org/downloads/macos/ (ou: brew install python)." ;;
    pt-PT:step_ff)   echo "[2/4] A verificar motor de vídeo FFmpeg..." ;;
    pt-PT:no_ff)     echo "FFmpeg não encontrado. Instale facilmente via Homebrew: brew install ffmpeg" ;;
    pt-PT:step_app)  echo "[3/4] A transferir e configurar o DAVID 1.0..." ;;
    pt-PT:step_venv) echo "      A instalar pacotes Python necessários..." ;;
    pt-PT:step_icon) echo "[4/4] A criar ~/Applications/DAVID 1.0.app..." ;;
    pt-PT:done)      echo "Concluído! O DAVID 1.0 está pronto em Aplicações e a iniciar." ;;

    pt-BR:title)     echo "=== DAVID 1.0 — Instalação 1-Clique macOS ===" ;;
    pt-BR:step_py)   echo "[1/4] Verificando Python 3.10+..." ;;
    pt-BR:no_py)     echo "Python 3.10+ não encontrado. Instale em https://www.python.org/downloads/macos/ (ou: brew install python)." ;;
    pt-BR:step_ff)   echo "[2/4] Verificando motor de vídeo FFmpeg..." ;;
    pt-BR:no_ff)     echo "FFmpeg não encontrado. Instale facilmente via Homebrew: brew install ffmpeg" ;;
    pt-BR:step_app)  echo "[3/4] Baixando e configurando o DAVID 1.0..." ;;
    pt-BR:step_venv) echo "      Instalando pacotes Python necessários..." ;;
    pt-BR:step_icon) echo "[4/4] Criando ~/Applications/DAVID 1.0.app..." ;;
    pt-BR:done)      echo "Pronto! O DAVID 1.0 está instalado em Aplicativos e iniciando agora." ;;

    de:title)      echo "=== DAVID 1.0 — macOS 1-Klick-Installation ===" ;;
    de:step_py)    echo "[1/4] Prüfe Python 3.10+..." ;;
    de:no_py)      echo "Python 3.10+ wurde nicht gefunden. Bitte unter https://www.python.org/downloads/macos/ installieren (oder: brew install python)." ;;
    de:step_ff)    echo "[2/4] Prüfe FFmpeg Videoschnitt..." ;;
    de:no_ff)      echo "FFmpeg fehlt. Einfach per Homebrew installieren: brew install ffmpeg" ;;
    de:step_app)   echo "[3/4] Lade & entpacke DAVID 1.0..." ;;
    de:step_venv)  echo "      Installiere benötigte Python-Pakete..." ;;
    de:step_icon)  echo "[4/4] Erstelle ~/Applications/DAVID 1.0.app..." ;;
    de:done)       echo "Fertig! DAVID 1.0 liegt unter Programme und startet jetzt." ;;
    *) echo "${key}" ;;
  esac
}

echo ""
msg title
echo ""

# Ensure common Homebrew paths are visible
export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"

msg step_py
PYTHON_BIN=""
for cand in python3 python3.13 python3.12 python3.11 python3.10; do
  if command -v "${cand}" >/dev/null 2>&1; then
    if "${cand}" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' >/dev/null 2>&1; then
      PYTHON_BIN="$(command -v "${cand}")"
      break
    fi
  fi
done

if [ -z "${PYTHON_BIN}" ] && command -v brew >/dev/null 2>&1; then
  brew install python || true
  if command -v python3 >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python3)"
  fi
fi

if [ -z "${PYTHON_BIN}" ]; then
  msg no_py
  read -r -p "Enter..." _
  exit 1
fi

msg step_ff
if ! command -v ffmpeg >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    brew install ffmpeg || true
  else
    msg no_ff
  fi
fi

msg step_app
mkdir -p "${INSTALL_ROOT}" "${DATA_DIR}" "${DATA_DIR}/logs" "${HOME}/Applications"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

ZIP_FILE="${TMP_DIR}/david.zip"
if [ -f "${SCRIPT_DIR}/payload/app.zip" ]; then
  cp "${SCRIPT_DIR}/payload/app.zip" "${ZIP_FILE}"
else
  curl -fL --retry 3 -o "${ZIP_FILE}" "${APP_ZIP_URL}"
fi

# Extract cleanly while preserving user's data/ directory
"${PYTHON_BIN}" - "${ZIP_FILE}" "${APP_DIR}" <<'PYEOF'
import sys, zipfile
from pathlib import Path

zip_path = Path(sys.argv[1])
target_dir = Path(sys.argv[2])
target_dir.mkdir(parents=True, exist_ok=True)
target_resolved = target_dir.resolve()

with zipfile.ZipFile(zip_path, "r") as zf:
    names = [n for n in zf.namelist() if n and not n.endswith("/")]
    prefix = ""
    if names and all("/" in n for n in names):
        first_top = names[0].split("/", 1)[0] + "/"
        if all(n.startswith(first_top) for n in names):
            prefix = first_top
    for info in zf.infolist():
        rel = info.filename[len(prefix):] if prefix and info.filename.startswith(prefix) else info.filename
        if not rel or rel.startswith("data/") or rel == "data":
            continue
        out = (target_dir / rel).resolve()
        if not str(out).startswith(str(target_resolved)):
            continue
        if info.is_dir() or rel.endswith("/"):
            out.mkdir(parents=True, exist_ok=True)
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(out, "wb") as dst:
                dst.write(src.read())
PYEOF

msg step_venv
if [ ! -x "${VENV_DIR}/bin/python" ]; then
  "${PYTHON_BIN}" -m venv "${VENV_DIR}"
fi
"${VENV_DIR}/bin/python" -m pip install --upgrade pip >/dev/null 2>&1 || true
"${VENV_DIR}/bin/python" -m pip install -r "${APP_DIR}/requirements.txt"

msg step_icon
rm -rf "${APP_BUNDLE}"
mkdir -p "${APP_BUNDLE}/Contents/MacOS" "${APP_BUNDLE}/Contents/Resources"

cat > "${APP_BUNDLE}/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>DAVID 1.0</string>
  <key>CFBundleDisplayName</key>
  <string>DAVID 1.0</string>
  <key>CFBundleIdentifier</key>
  <string>de.carloslucas.david</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleExecutable</key>
  <string>DAVID</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
PLIST

if [ -f "${APP_DIR}/frontend/icons/icon-512.png" ]; then
  cp "${APP_DIR}/frontend/icons/icon-512.png" "${APP_BUNDLE}/Contents/Resources/AppIcon.png"
fi

cat > "${APP_BUNDLE}/Contents/MacOS/DAVID" <<'LAUNCHER'
#!/usr/bin/env bash
export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"
INSTALL_ROOT="${HOME}/Library/Application Support/DAVID"
export DAVID_DATA_DIR="${INSTALL_ROOT}/data"
export PYTHONUTF8=1

if curl -fsS http://127.0.0.1:8765/api/health >/dev/null 2>&1; then
  open "http://127.0.0.1:8765"
  exit 0
fi

cd "${INSTALL_ROOT}/app"
mkdir -p "${DAVID_DATA_DIR}/logs"
nohup "${INSTALL_ROOT}/.venv/bin/python" app.py --open >> "${DAVID_DATA_DIR}/logs/launcher.log" 2>&1 &
exit 0
LAUNCHER
chmod +x "${APP_BUNDLE}/Contents/MacOS/DAVID"

echo ""
msg done
open "${APP_BUNDLE}" || true
