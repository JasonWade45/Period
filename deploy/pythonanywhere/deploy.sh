#!/usr/bin/env bash
# Deploy Period (CycleCare) to PythonAnywhere (free plan).
#
# Run this inside a PythonAnywhere Bash console. It never asks for a password
# and never touches the account; the final "pa website create" command is
# printed for the user to run (it needs the API token generated in the account).
#
# Usage:
#   bash deploy/pythonanywhere/deploy.sh
#
# Override defaults with env vars, e.g.:
#   APP_DIR=/home/ThebigJ/Period VENV_NAME=period PYTHON_VERSION=3.12 bash deploy/pythonanywhere/deploy.sh

set -euo pipefail

USERNAME="${PA_USERNAME:-ThebigJ}"
REPO_URL="${REPO_URL:-https://github.com/JasonWade45/Period.git}"
APP_DIR="${APP_DIR:-/home/$USERNAME/Period}"
VENV_NAME="${VENV_NAME:-period}"
PYTHON_VERSION="${PYTHON_VERSION:-}"
DOMAIN="${DOMAIN:-$USERNAME.pythonanywhere.com}"

log() { printf '\n==> %s\n' "$*"; }

# ---------------------------------------------------------------- clone / pull
log "Clone or update repository"
if [ -d "$APP_DIR/.git" ]; then
    cd "$APP_DIR"
    git pull --ff-only
else
    mkdir -p "$(dirname "$APP_DIR")"
    git clone "$REPO_URL" "$APP_DIR"
    cd "$APP_DIR"
fi

# --------------------------------------------------------------- virtualenv
log "Create / activate virtualenv"
VENV_DIR="$HOME/.virtualenvs/$VENV_NAME"
# Resolve a Python interpreter (PythonAnywhere has python3.12; local may have python)
if [ -n "$PYTHON_VERSION" ]; then
    PYBIN="python${PYTHON_VERSION}"
else
    PYBIN=""
fi
if [ -z "$PYBIN" ] || ! command -v "$PYBIN" >/dev/null 2>&1; then
    for cand in python3.12 python3.11 python3.10 python python3; do
        if command -v "$cand" >/dev/null 2>&1; then PYBIN="$cand"; break; fi
    done
fi
if [ ! -d "$VENV_DIR" ]; then
    if command -v mkvirtualenv >/dev/null 2>&1; then
        mkvirtualenv "$VENV_NAME" --python="$PYBIN"
    else
        "$PYBIN" -m venv "$VENV_DIR"
    fi
fi
# shellcheck disable=SC1091
source "$VENV_DIR/bin/activate"

# ----------------------------------------------------------------- deps
log "Install dependencies"
python -m pip install --upgrade pip
pip install -r requirements.txt

# ----------------------------------------------------------- data + audit dirs
log "Prepare data/ and audit/"
mkdir -p "$APP_DIR/data" "$APP_DIR/audit"

# -------------------------------------------------------------- secrets in .env
log "Generate secrets if missing in .env"
ENV_FILE="$APP_DIR/.env"
touch "$ENV_FILE"

set_env_if_empty() {
    # $1 = key, $2 = value
    local key="$1" value="$2"
    if grep -qE "^${key}=.+" "$ENV_FILE" 2>/dev/null; then
        return 0
    fi
    # remove any empty/old line for this key
    sed -i "/^${key}=/d" "$ENV_FILE" 2>/dev/null || true
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
}

if ! grep -qE '^AUTH_SECRET=.+' "$ENV_FILE"; then
    set_env_if_empty AUTH_SECRET "$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
fi
if ! grep -qE '^DB_ENCRYPTION_KEY=.+' "$ENV_FILE"; then
    set_env_if_empty DB_ENCRYPTION_KEY "$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
fi
if ! grep -qE '^FIELD_ENCRYPTION_KEY=.+' "$ENV_FILE"; then
    set_env_if_empty FIELD_ENCRYPTION_KEY "$(python -c 'import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())')"
fi

# Ensure DB_PATH / KB_DB_PATH point at the persistent data dir (defaults already do).
if ! grep -qE '^DB_PATH=' "$ENV_FILE"; then
    printf 'DB_PATH=data/cyclecare.db\n' >> "$ENV_FILE"
fi
if ! grep -qE '^KB_DB_PATH=' "$ENV_FILE"; then
    printf 'KB_DB_PATH=data/kb.db\n' >> "$ENV_FILE"
fi

# ----------------------------------------------------------------- migrations
log "Run migrations (creates encrypted DB on first run)"
cd "$APP_DIR"
python -m app.services.migrations --db data/cyclecare.db || true

# ----------------------------------------------------------- print create cmd
log "Create the ASGI website (run this yourself)"
UVICORN="$VENV_DIR/bin/uvicorn"
CREATE_CMD="$UVICORN --app-dir $APP_DIR --uds \${DOMAIN_SOCKET} app.main:app"
echo
echo "Run this single command to publish the site:"
echo "  pa website create --domain $DOMAIN --command '$CREATE_CMD'"
echo
echo "Then open: https://$DOMAIN"
echo
echo "Notes:"
echo "  - Free plan: outbound network is allowlisted. Groq API (GROQ_API_KEY) may"
echo "    not be reachable; AI chat will use the safe fallback reply until a plan"
echo "    with unrestricted outbound is used. Set GROQ_API_KEY in .env if allowed."
echo "  - KB embedding backend stays 'local' (no model download needed)."
echo "  - Web app expires after 1 month on free plan: renew from the Web tab."
echo "  - Static files are served by the app itself (no PA static mappings)."
echo "Done."
