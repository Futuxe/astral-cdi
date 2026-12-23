#!/usr/bin/env bash
# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
# astral-wrapper.sh — symlinked to ~/.local/bin/astral.
# Activates the managed venv and execs the real astral CLI.

ASTRAL_HOME="${ASTRAL_HOME:-$HOME/.astral}"
VENV="$ASTRAL_HOME/.venv"

if [[ ! -d "$VENV" ]]; then
    echo "astral: venv not found at $VENV" >&2
    echo "Re-run the installer: curl -fsSL https://codeWithNitish01.github.io/Astral/install.sh | bash" >&2
    exit 1
fi

exec "$VENV/bin/astral" "$@"
